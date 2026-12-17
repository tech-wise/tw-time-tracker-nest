// Purpose: Accept a password and either open a session or require a one-time code.
// Boundary: No HTTP and no cookies. Lockout thresholds come from LockoutPolicy.
import { Injectable } from "@nestjs/common";
import { AuthRepository } from "../repositories/auth.repository";
import { AccountBlockedError, AccountInactiveError, InvalidCredentialsError, LoginCooldownError } from "../errors/auth.errors";
import { AuthUser, LockoutPolicy, LoginCommand, LoginContext, LoginResult } from "../types";
import { failedPasswordAction, minutesFromMs, normalizeEmail, signInRefusal } from "./sign-in";
import { AuthCrypto, Clock, Mailer, PasswordHasher, SecurityLog } from "../adapters/ports";
import { loginCodeEmail, PublicLinks } from "../../../mail/transactional-email";
import { securityEvent } from "./security-event";
import { SessionIssuer } from "./session-issuer";
import { isBrowserDeviceId, legacyDeviceToken, parseDeviceVault, putDeviceToken, serializeDeviceVault } from "./device-vault";
import { randomUUID } from "node:crypto";

const FAILURE_WINDOW_MS = 5 * 60 * 1000;
// Equality, not a greater-than check: the alert fires once, on the count that crosses the threshold.
const IP_FAILURE_ALERT_AT = 21;
const ACCOUNT_FAILURE_ALERT_AT = 11;

@Injectable()
export class LoginService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordHasher,
    private readonly crypto: AuthCrypto,
    private readonly clock: Clock,
    private readonly security: SecurityLog,
    private readonly mail: Mailer,
    private readonly sessions: SessionIssuer,
    private readonly policy: LockoutPolicy,
    private readonly links: PublicLinks,
  ) {}

  // Password first. A trusted device returns a session; anything else emails a code.
  // otp_required always includes a browser deviceId so OTP+trust can upsert the same binding.
  async login(command: LoginCommand): Promise<LoginResult> {
    const context = this.context(command);
    const user = await this.accountAllowedToSignIn(context);
    await this.requirePassword(user, context);
    await this.recordSuccessfulPassword(user, context);
    return (await this.sessionForTrustedDevice(user, context)) ?? (await this.sendSignInCode(user, context));
  }

  private browserDeviceId(command: LoginCommand): string {
    return isBrowserDeviceId(command.deviceId) ? command.deviceId!.trim() : randomUUID();
  }

  // One clock reading for the whole attempt, and the email compared in one form.
  private context(command: LoginCommand): LoginContext {
    return { ...command, email: normalizeEmail(command.email), now: this.clock.now() };
  }

  // Unknown, blocked, inactive, and cooled-down accounts stop here. The password is not checked yet.
  private async accountAllowedToSignIn(context: LoginContext): Promise<AuthUser> {
    const user = await this.repository.findUserByEmail(context.email);
    if (!user) {
      return this.rejectUnknownEmail(context);
    }
    await this.rejectIfRefused(user, context);
    return user;
  }

  private async rejectUnknownEmail(context: LoginContext): Promise<never> {
    // Run a real hash check so a missing account takes about as long as a wrong password.
    await this.passwords.equalize(context.password);
    await this.recordFailure(null, context, "unknown_email", "login_failed");
    throw new InvalidCredentialsError();
  }

  // A cooldown rejects the attempt without looking at the password, so the counter stays frozen.
  private async rejectIfRefused(user: AuthUser, context: LoginContext): Promise<void> {
    const refusal = signInRefusal(user, context.now);
    if (!refusal) {
      return;
    }
    if (refusal.kind === "blocked") {
      await this.recordFailure(user, context, "blocked", "login_blocked");
      throw new AccountBlockedError();
    }
    if (refusal.kind === "inactive") {
      await this.recordFailure(user, context, "inactive", "login_failed");
      throw new AccountInactiveError();
    }
    await this.recordFailure(user, context, "cooldown", "login_cooldown");
    throw new LoginCooldownError(refusal.retryAfterSeconds);
  }

  // A match continues. A miss updates the failure count and does not return.
  private async requirePassword(user: AuthUser, context: LoginContext): Promise<void> {
    const matches = await this.passwords.verify(user.passwordHash, context.password);
    if (!matches) {
      await this.rejectWrongPassword(user, context);
    }
  }

  // The failure that reaches 3 starts the cooldown. The one that reaches 7 blocks the account and revokes its sessions.
  private async rejectWrongPassword(user: AuthUser, context: LoginContext): Promise<never> {
    const action = failedPasswordAction(user, this.policy, context.now);
    if (action.kind === "block") {
      await this.repository.blockUser(user.id, action.failedLoginCount, context.now);
      await this.recordFailure(user, context, "blocked", "login_blocked", true);
      throw new AccountBlockedError();
    }
    if (action.kind === "cooldown") {
      await this.repository.startCooldown(user.id, action.failedLoginCount, action.cooldownUntil);
      await this.recordFailure(user, context, "cooldown", "login_cooldown");
      throw new LoginCooldownError(action.retryAfterSeconds);
    }
    await this.repository.setFailedCount(user.id, action.failedLoginCount);
    await this.recordFailure(user, context, "invalid_credentials", "login_failed");
    throw new InvalidCredentialsError();
  }

  // A correct password clears the failure counter and the cooldown before any session is issued.
  private async recordSuccessfulPassword(user: AuthUser, context: LoginContext): Promise<void> {
    await this.repository.clearFailures(user.id);
    await this.repository.writeAttempt({
      email: context.email,
      userId: user.id,
      succeeded: true,
      reason: "success",
      now: context.now,
      eventType: "login_succeeded",
      outcome: "success",
      ...context.meta,
    });
    this.security.write(securityEvent("login_succeeded", "success", user.id, context.meta));
  }

  // A matching vault (or legacy) secret for this user skips the code and slides that binding's expiry forward.
  private async sessionForTrustedDevice(user: AuthUser, context: LoginContext): Promise<LoginResult | null> {
    if (!context.deviceToken) {
      return null;
    }
    const vault = parseDeviceVault(context.deviceToken);
    const vaultToken = vault[user.id];
    const legacy = vaultToken ? null : legacyDeviceToken(context.deviceToken);
    const secret = vaultToken ?? legacy;
    if (!secret) {
      return null;
    }
    const browserId = isBrowserDeviceId(context.deviceId) ? context.deviceId!.trim() : undefined;
    const device = await this.repository.findActiveDevice(
      user.id,
      this.crypto.sha256(secret),
      context.now,
      browserId,
    );
    if (!device) {
      return null;
    }
    const expiresAt = new Date(context.now.getTime() + this.policy.deviceTtlMs);
    await this.repository.touchDevice(device.id, context.now, expiresAt);
    const issued = await this.sessions.issue(user.id, context.meta);
    const session = await this.repository.findProfile(user.id);
    const nextVault = vaultToken ? vault : putDeviceToken(vault, user.id, secret);
    return {
      kind: "session",
      session,
      ...issued,
      deviceToken: serializeDeviceVault(nextVault),
      deviceId: device.deviceId,
    };
  }

  // The code goes out by email. Only the HMAC is stored, and it replaces any login code still open.
  private async sendSignInCode(user: AuthUser, context: LoginContext): Promise<LoginResult> {
    const code = this.crypto.otpCode();
    const expiresAt = new Date(context.now.getTime() + this.policy.otpTtlMs);
    const id = await this.repository.openLoginOtp({
      userId: user.id,
      codeHash: this.crypto.hmacOtp(code),
      expiresAt,
      maxAttempts: this.policy.otpMaxAttempts,
      now: context.now,
    });
    const minutes = minutesFromMs(this.policy.otpTtlMs);
    await this.mail.send({
      to: user.email,
      ...loginCodeEmail({ code, minutes, verifyUrl: this.links.verifyPage() }),
    });
    this.security.write(securityEvent("otp_sent", "success", user.id, context.meta));
    return {
      kind: "otp_required",
      oneTimePassword: { id, purpose: "login", expiresAt: expiresAt.toISOString() },
      deviceId: this.browserDeviceId(context),
    };
  }

  // Stores the failed attempt, then raises an alert if this IP or account just crossed the burst count.
  private async recordFailure(
    user: AuthUser | null,
    context: LoginContext,
    reason: string,
    eventType: string,
    alert = false,
  ): Promise<void> {
    await this.repository.writeAttempt({
      email: context.email,
      userId: user?.id ?? null,
      succeeded: false,
      reason,
      now: context.now,
      eventType,
      outcome: "failure",
      ...context.meta,
    });
    const burst = await this.failureBurst(context.meta.ipAddress, user?.id ?? null, context.now);
    this.security.write(securityEvent(eventType, "failure", user?.id ?? null, context.meta, alert || burst));
  }

  // True only on the single count that crosses the threshold, so one burst does not alert on every later failure.
  private async failureBurst(ipAddress: string | null, userId: string | null, now: Date): Promise<boolean> {
    const since = new Date(now.getTime() - FAILURE_WINDOW_MS);
    if (ipAddress && (await this.repository.countFailedSince({ since, ipAddress })) === IP_FAILURE_ALERT_AT) {
      return true;
    }
    if (userId && (await this.repository.countFailedSince({ since, userId })) === ACCOUNT_FAILURE_ALERT_AT) {
      return true;
    }
    return false;
  }
}

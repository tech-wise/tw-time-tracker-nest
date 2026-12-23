// Purpose: Request a reset, confirm a reset, or change the signed-in password.
// Boundary: A reset request always succeeds the same way for the caller. Unknown, inactive, and blocked emails are still written to the security log. It does not reactivate or unblock an account.
import { Injectable } from "@nestjs/common";
import { AuthRepository } from "../repositories/auth.repository";
import { InvalidCredentialsError, InvalidOtpError } from "../errors/auth.errors";
import { AuthUser, ChangePassword, ConfirmReset, LockoutPolicy, OpenReset, RequestMeta, SessionTokens } from "../types";
import { accountHasLeft, codeAttemptsExhausted, minutesFromMs, normalizeEmail } from "./sign-in";
import { AuthCrypto, Clock, Mailer, PasswordHasher, SecurityLog } from "../adapters/ports";
import { passwordResetEmail, PublicLinks } from "../../../mail/transactional-email";
import { securityEvent } from "./security-event";
import { SessionIssuer } from "./session-issuer";

@Injectable()
export class PasswordService {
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

  async requestReset(email: string, meta: RequestMeta): Promise<void> {
    // Missing, inactive, and blocked accounts follow the same HTTP path, so the response does not reveal who has an account.
    // Those attempts are still logged so probing shows up in the security feed.
    const account = await this.repository.findUserByEmail(normalizeEmail(email));
    const accountId = account?.id ?? null;
    if (this.canReceiveReset(account)) {
      await this.sendResetCode(account, meta);
      return;
    }
    this.security.write(
      securityEvent("password_reset_requested", "failure", accountId, meta, false, this.resetDeniedReason(account)),
    );
  }

  // Replaces the hash, clears the failure counter, and revokes every refresh token and trusted device.
  async confirmReset(command: ConfirmReset): Promise<void> {
    const now = this.clock.now();
    const otp = await this.openResetCode(command.email, now);
    await this.requireMatchingResetCode(otp, command, now);
    await this.storeNewPassword(otp, command.password, now);
    this.security.write(securityEvent("password_reset_completed", "success", otp.userId, command.meta));
  }

  // The current password must match. The new session cookies replace the old ones.
  async change(command: ChangePassword): Promise<SessionTokens> {
    const user = await this.accountWithCurrentPassword(command);
    const now = this.clock.now();
    await this.repository.replacePassword({
      userId: user.id,
      passwordHash: await this.passwords.hash(command.password),
      now,
    });
    const issued = await this.sessions.issue(user.id, command.meta);
    this.security.write(securityEvent("password_changed", "success", user.id, command.meta));
    return issued;
  }

  // Inactive and blocked accounts are not emailed a code.
  private canReceiveReset(user: AuthUser | null): user is AuthUser {
    return user !== null && user.isActive && user.blockedAt === null && !accountHasLeft(user.employmentStatus);
  }

  // Machine reason for the security log only. Never returned to the client.
  private resetDeniedReason(user: AuthUser | null): string {
    if (user === null) {
      return "unknown_email";
    }
    if (!user.isActive || accountHasLeft(user.employmentStatus)) {
      return "inactive";
    }
    if (user.blockedAt !== null) {
      return "blocked";
    }
    return "denied";
  }

  // Opening a reset cancels any reset code this user still has open.
  private async sendResetCode(user: AuthUser, meta: RequestMeta): Promise<void> {
    const now = this.clock.now();
    const code = this.crypto.otpCode();
    const expiresAt = new Date(now.getTime() + this.policy.otpTtlMs);
    await this.repository.openPasswordReset({
      userId: user.id,
      codeHash: this.crypto.hmacOtp(code),
      expiresAt,
      maxAttempts: this.policy.otpMaxAttempts,
      now,
      meta,
    });
    const minutes = minutesFromMs(this.policy.otpTtlMs);
    await this.mail.send({
      to: user.email,
      ...passwordResetEmail({ code, minutes, resetUrl: this.links.resetPasswordPage() }),
    });
    this.security.write(securityEvent("password_reset_requested", "success", user.id, meta));
  }

  // An unknown email and a code that cannot be used throw the same error.
  private async openResetCode(email: string, now: Date): Promise<OpenReset> {
    const otp = await this.repository.findPasswordResetOtp(normalizeEmail(email), now);
    if (otp && (await this.repository.userCanReset(otp.userId))) {
      return otp;
    }
    throw new InvalidOtpError();
  }

  // Same HMAC compare as sign-in codes.
  private async requireMatchingResetCode(otp: OpenReset, command: ConfirmReset, now: Date): Promise<void> {
    const presented = this.crypto.hmacOtp(command.code);
    if (this.crypto.sameHash(presented, otp.codeHash)) {
      return;
    }
    await this.rejectWrongResetCode(otp, command.meta, now);
  }

  // The fifth wrong code cancels the reset. It does not block the account.
  private async rejectWrongResetCode(otp: OpenReset, meta: RequestMeta, now: Date): Promise<never> {
    const attempts = await this.repository.registerWrongOtp(otp.otpId);
    const exhausted = codeAttemptsExhausted(attempts, otp.maxAttempts);
    if (exhausted) {
      await this.repository.cancelPasswordReset(otp.resetId, otp.otpId, now);
    }
    this.security.write(securityEvent("otp_failed", "failure", otp.userId, meta, exhausted));
    throw new InvalidOtpError();
  }

  // The repository clears mustChangePassword. It leaves isActive and blockedAt alone.
  private async storeNewPassword(otp: OpenReset, password: string, now: Date): Promise<void> {
    await this.repository.completePasswordReset({
      userId: otp.userId,
      resetId: otp.resetId,
      otpId: otp.otpId,
      passwordHash: await this.passwords.hash(password),
      now,
    });
  }

  // A wrong current password fails before the new one is stored.
  private async accountWithCurrentPassword(command: ChangePassword): Promise<AuthUser> {
    const user = await this.repository.findUserById(command.userId);
    const matches = user !== null && (await this.passwords.verify(user.passwordHash, command.currentPassword));
    if (!user || !matches) {
      throw new InvalidCredentialsError();
    }
    return user;
  }
}

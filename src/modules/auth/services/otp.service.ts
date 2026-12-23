// Purpose: Check a sign-in code and open a session.
// Boundary: Does not send the code. In development the bypass code stands in for the emailed one, and a code must still be open. The fifth wrong code cancels that code and does not affect the password lockout.
import { Injectable } from "@nestjs/common";
import { AuthRepository } from "../repositories/auth.repository";
import { AccountInactiveError, InvalidOtpError } from "../errors/auth.errors";
import { IssuedSession, LoginOtpRecord, RequestMeta, SessionView, VerifyLoginCode } from "../types";
import { codeAttemptsExhausted } from "./sign-in";
import { AuthCrypto, Clock, OtpBypass, SecurityLog } from "../adapters/ports";
import { securityEvent } from "./security-event";
import { SessionIssuer } from "./session-issuer";

@Injectable()
export class OtpService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly crypto: AuthCrypto,
    private readonly clock: Clock,
    private readonly security: SecurityLog,
    private readonly sessions: SessionIssuer,
    private readonly bypass: OtpBypass,
  ) {}

  // A matching code is consumed once, then the session cookies are issued. Trusting the device is optional.
  async verify(command: VerifyLoginCode): Promise<IssuedSession & { session: SessionView }> {
    const now = this.clock.now();
    const otp = await this.openCode(command, now);
    await this.requireMatchingCode(otp, command, now);
    if (!(await this.repository.userCanUseSession(otp.userId))) {
      throw new AccountInactiveError();
    }
    await this.repository.consumeOtp(otp.id, now);
    const issued = await this.sessions.issue(otp.userId, command.meta, this.deviceToTrust(command));
    this.recordVerification(otp.userId, command);
    return { session: await this.repository.findProfile(otp.userId), ...issued, deviceId: command.deviceId };
  }

  // Missing, expired, and already-used codes all fail the same way, with no user id in the log.
  private async openCode(command: VerifyLoginCode, now: Date): Promise<LoginOtpRecord> {
    const otp = await this.repository.findOpenLoginOtpById(command.oneTimePasswordId, now);
    if (otp) {
      return otp;
    }
    this.security.write(securityEvent("otp_failed", "failure", null, command.meta));
    throw new InvalidOtpError();
  }

  // Compare HMACs so the stored code and the typed code are never compared as plain text. The development bypass code passes for an open code, and only in development.
  private async requireMatchingCode(otp: LoginOtpRecord, command: VerifyLoginCode, now: Date): Promise<void> {
    if (this.bypass.accepts(command.code)) {
      return;
    }
    const presented = this.crypto.hmacOtp(command.code);
    if (this.crypto.sameHash(presented, otp.codeHash)) {
      return;
    }
    await this.rejectWrongCode(otp, command.meta, now);
  }

  // A wrong code does not count as a failed password. The fifth wrong code cancels this one and alerts.
  private async rejectWrongCode(otp: LoginOtpRecord, meta: RequestMeta, now: Date): Promise<never> {
    const attempts = await this.repository.registerWrongOtp(otp.id);
    const exhausted = codeAttemptsExhausted(attempts, otp.maxAttempts);
    if (exhausted) {
      await this.repository.cancelLoginOtp(otp.id, now);
    }
    this.security.write(securityEvent("otp_failed", "failure", otp.userId, meta, exhausted));
    throw new InvalidOtpError();
  }

  // No device vault update unless the caller asked to trust this browser. The label was derived from its User-Agent.
  private deviceToTrust(command: VerifyLoginCode): { label: string; deviceId: string; existingVault: Record<string, string> } | undefined {
    if (!command.trustDevice) {
      return undefined;
    }
    return { label: command.deviceLabel, deviceId: command.deviceId, existingVault: command.deviceVault };
  }

  // Trusting the browser is its own event. A code used without trust is just a successful check.
  private recordVerification(userId: string, command: VerifyLoginCode): void {
    const eventType = command.trustDevice ? "device_trusted" : "otp_succeeded";
    this.security.write(securityEvent(eventType, "success", userId, command.meta));
  }
}

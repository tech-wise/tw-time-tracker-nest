// Purpose: Shared in-memory OTP fakes for OtpService specs.
// Boundary: Stands in for PostgreSQL, crypto, the clock, and the security log. No HTTP.
import { AuthRepository } from "../repositories/auth.repository";
import { LockoutPolicy, RequestMeta } from "../types";
import { DevelopmentOtpBypass } from "../adapters/development-otp-bypass";
import { AuthCrypto, Clock, SecurityLog } from "../adapters/ports";
import { OtpService } from "./otp.service";
import { SessionIssuer } from "./session-issuer";

export const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "test", requestId: "req-1" };
export const now = new Date("2026-12-15T00:00:00.000Z");
export const browserId = "11111111-1111-4111-8111-111111111111";

export function build(bypassCode: string | null = null, canUseSession = true) {
  const trusted: { label: string; deviceId: string; userId: string }[] = [];
  const events: string[] = [];
  const repository = {
    findOpenLoginOtpById: () => Promise.resolve({ id: "otp-1", userId: "user-1", codeHash: "hash:K7M2QP", attemptCount: 0, maxAttempts: 5, expiresAt: now }),
    consumeOtp: () => Promise.resolve(),
    registerWrongOtp: () => Promise.resolve(1),
    userCanUseSession: () => Promise.resolve(canUseSession),
    createRefreshToken: () => Promise.resolve(),
    upsertTrustedDevice: (input: { label: string; deviceId: string; userId: string }) => {
      trusted.push(input);
      return Promise.resolve();
    },
    findProfile: () => Promise.resolve({ user: { id: "user-1" } }),
  } as unknown as AuthRepository;
  const crypto = {
    hmacOtp: (code: string) => `hash:${code}`,
    sameHash: (a: string, b: string) => a === b,
    sha256: (value: string) => `sha:${value}`,
    randomToken: () => "random-token",
    accessToken: () => "access",
  } as unknown as AuthCrypto;
  const clock = { now: () => now } as Clock;
  const security = { write: (notice: { eventType: string }) => events.push(notice.eventType) } as unknown as SecurityLog;
  const policy = new LockoutPolicy(3, 7, 900, 600_000, 5, 604_800_000, 2_592_000_000);
  const sessions = new SessionIssuer(repository, crypto, clock, policy);
  return { service: new OtpService(repository, crypto, clock, security, sessions, new DevelopmentOtpBypass(bypassCode)), trusted, events };
}

export const baseVerify = {
  oneTimePasswordId: "otp-1",
  code: "K7M2QP",
  deviceLabel: "Chrome on Windows",
  deviceId: browserId,
  deviceVault: {} as Record<string, string>,
  meta,
};

// Purpose: Shared in-memory login fakes for LoginService specs.
// Boundary: Stands in for PostgreSQL, hashing, crypto, mail, and the clock. No HTTP.
import { AuthRepository } from "../repositories/auth.repository";
import { AuthUser, LockoutPolicy, RequestMeta, SessionView, TrustedDeviceView } from "../types";
import { AuthCrypto, Clock, Mailer, PasswordHasher, SecurityLog } from "../adapters/ports";
import { LoginService } from "./login.service";
import { SessionIssuer } from "./session-issuer";

export const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "test", requestId: "req-1" };
export const now = new Date("2026-12-15T00:00:00.000Z");

export function user(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: "user-1",
    email: "ceo@tw.local",
    passwordHash: "hash",
    isActive: true,
    employmentStatus: "PERMANENT",
    mustChangePassword: false,
    failedLoginCount: 0,
    cooldownUntil: null,
    blockedAt: null,
    ...overrides,
  };
}

export class FakeRepo extends AuthRepository {
  attempts: string[] = [];
  failedCount = 0;
  blocked = false;
  cooldown: Date | null = null;
  otpId: string | null = null;
  found: AuthUser | null = null;
  device: { id: string; deviceId: string } | null = null;
  families: string[] = [];
  upserts: Array<{ userId: string; deviceId: string; label: string }> = [];

  findUserByEmail(): Promise<AuthUser | null> {
    return Promise.resolve(this.found);
  }
  findUserById(): Promise<AuthUser | null> {
    return Promise.resolve(this.found);
  }
  findProfile(): Promise<SessionView> {
    return Promise.resolve({
      mustChangePassword: false,
      user: {
        id: "user-1",
        email: "ceo@tw.local",
        firstName: "Sara",
        lastName: "Khan",
        role: { slug: "CEO", name: "Chief Executive Officer" },
        permissions: [],
      },
    });
  }
  findLiveProfile(userId: string): Promise<SessionView | null> {
    return this.findProfile().then((session) => (session.user.id === userId ? session : null));
  }
  writeAttempt(input: { reason: string }): Promise<void> {
    this.attempts.push(input.reason);
    return Promise.resolve();
  }
  setFailedCount(_userId: string, count: number): Promise<void> {
    this.failedCount = count;
    return Promise.resolve();
  }
  startCooldown(_userId: string, count: number, until: Date): Promise<void> {
    this.failedCount = count;
    this.cooldown = until;
    return Promise.resolve();
  }
  blockUser(_userId: string, count: number): Promise<void> {
    this.blocked = true;
    this.failedCount = count;
    return Promise.resolve();
  }
  clearFailures(): Promise<void> {
    this.failedCount = 0;
    return Promise.resolve();
  }
  countFailedSince(): Promise<number> {
    return Promise.resolve(1);
  }
  openLoginOtp(): Promise<string> {
    this.otpId = "otp-1";
    return Promise.resolve("otp-1");
  }
  findOpenLoginOtpById(): Promise<null> {
    return Promise.resolve(null);
  }
  userCanUseSession(): Promise<boolean> {
    return Promise.resolve(true);
  }
  registerWrongOtp(): Promise<number> {
    return Promise.resolve(1);
  }
  cancelLoginOtp(): Promise<void> {
    return Promise.resolve();
  }
  consumeOtp(): Promise<void> {
    return Promise.resolve();
  }
  findActiveDevice(): Promise<{ id: string; deviceId: string } | null> {
    return Promise.resolve(this.device);
  }
  touchDevice(): Promise<void> {
    return Promise.resolve();
  }
  createRefreshToken(input: { familyId: string }): Promise<void> {
    this.families.push(input.familyId);
    return Promise.resolve();
  }
  upsertTrustedDevice(input: { userId: string; deviceId: string; label: string }): Promise<void> {
    this.upserts.push({ userId: input.userId, deviceId: input.deviceId, label: input.label });
    return Promise.resolve();
  }
  findRefreshByHash(): Promise<null> {
    return Promise.resolve(null);
  }
  rotateRefresh(): Promise<void> {
    return Promise.resolve();
  }
  revokeFamily(): Promise<void> {
    return Promise.resolve();
  }
  sessionIsLive(): Promise<boolean> {
    return Promise.resolve(true);
  }
  revokeAllSessions(): Promise<void> {
    return Promise.resolve();
  }
  userCanReset(): Promise<boolean> {
    return Promise.resolve(true);
  }
  openPasswordReset(): Promise<void> {
    return Promise.resolve();
  }
  findPasswordResetOtp(): Promise<null> {
    return Promise.resolve(null);
  }
  cancelPasswordReset(): Promise<void> {
    return Promise.resolve();
  }
  completePasswordReset(): Promise<void> {
    return Promise.resolve();
  }
  replacePassword(): Promise<void> {
    return Promise.resolve();
  }
  listDevices(): Promise<TrustedDeviceView[]> {
    return Promise.resolve([]);
  }
  revokeDevice(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

class FakeHasher extends PasswordHasher {
  async hash(plain: string): Promise<string> {
    return `hashed:${plain}`;
  }
  async verify(_hash: string, plain: string): Promise<boolean> {
    return plain === "correct-password";
  }
  async equalize(): Promise<void> {}
}

class FakeCrypto extends AuthCrypto {
  randomToken(): string {
    return "token";
  }
  sha256(value: string): string {
    return `sha:${value}`;
  }
  otpCode(): string {
    return "123456";
  }
  hmacOtp(code: string): string {
    return `hmac:${code}`;
  }
  sameHash(left: string, right: string): boolean {
    return left === right;
  }
  accessToken(userId: string, sessionId: string): string {
    return `access:${userId}:${sessionId}`;
  }
  readAccessToken(): { userId: string; sessionId: string } | null {
    return null;
  }
}

class FakeClock extends Clock {
  now(): Date {
    return now;
  }
}

class FakeLog extends SecurityLog {
  events: string[] = [];
  write(notice: { eventType: string }): void {
    this.events.push(notice.eventType);
  }
}

export class FakeMail extends Mailer {
  sent = 0;
  async send(): Promise<void> {
    this.sent += 1;
  }
}

export function service(repo: FakeRepo): { login: LoginService; mail: FakeMail } {
  const mail = new FakeMail();
  const crypto = new FakeCrypto();
  const clock = new FakeClock();
  const policy = new LockoutPolicy(3, 7, 900, 600_000, 5, 604_800_000, 2_592_000_000);
  const issuer = new SessionIssuer(repo, crypto, clock, policy);
  const login = new LoginService(repo, new FakeHasher(), crypto, clock, new FakeLog(), mail, issuer, policy);
  return { login, mail };
}

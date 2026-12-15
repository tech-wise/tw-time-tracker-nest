// Purpose: List the database operations auth services may call.
// Boundary: No SQL. PrismaAuthRepository is the only implementation.
import {
  AuthUser,
  LoginOtpRecord,
  PasswordResetOtp,
  RefreshRecord,
  RequestMeta,
  SessionView,
  TrustedDeviceView,
} from "./auth.types";

export type AttemptWrite = RequestMeta & {
  email: string;
  userId: string | null;
  succeeded: boolean;
  reason: string;
  now: Date;
  eventType: string;
  outcome: "success" | "failure";
};

export abstract class AuthRepository {
  abstract findUserByEmail(email: string): Promise<AuthUser | null>;
  abstract findUserById(id: string): Promise<AuthUser | null>;
  abstract findProfile(userId: string): Promise<SessionView>;
  abstract writeAttempt(input: AttemptWrite): Promise<void>;
  abstract setFailedCount(userId: string, count: number): Promise<void>;
  abstract startCooldown(userId: string, count: number, until: Date): Promise<void>;
  abstract blockUser(userId: string, count: number, now: Date): Promise<void>;
  abstract clearFailures(userId: string): Promise<void>;
  abstract countFailedSince(input: { since: Date; ipAddress?: string; userId?: string }): Promise<number>;
  abstract openLoginOtp(input: {
    userId: string;
    codeHash: string;
    expiresAt: Date;
    maxAttempts: number;
    now: Date;
  }): Promise<string>;
  abstract findOpenLoginOtpById(id: string, now: Date): Promise<LoginOtpRecord | null>;
  abstract userCanUseSession(userId: string): Promise<boolean>;
  abstract registerWrongOtp(otpId: string): Promise<number>;
  abstract cancelLoginOtp(otpId: string, now: Date): Promise<void>;
  abstract consumeOtp(otpId: string, now: Date): Promise<void>;
  abstract findActiveDevice(userId: string, tokenHash: string, now: Date): Promise<{ id: string } | null>;
  abstract touchDevice(id: string, now: Date, expiresAt: Date): Promise<void>;
  abstract createRefreshToken(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    meta: RequestMeta;
  }): Promise<void>;
  abstract createTrustedDevice(input: {
    userId: string;
    tokenHash: string;
    label: string;
    expiresAt: Date;
    now: Date;
    meta: RequestMeta;
  }): Promise<void>;
  abstract findRefreshByHash(tokenHash: string): Promise<RefreshRecord | null>;
  abstract rotateRefresh(input: {
    currentId: string;
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    now: Date;
    meta: RequestMeta;
  }): Promise<void>;
  abstract revokeFamily(familyId: string, now: Date): Promise<void>;
  abstract sessionIsLive(familyId: string, userId: string, now: Date): Promise<boolean>;
  abstract revokeAllSessions(userId: string, now: Date): Promise<void>;
  abstract userCanReset(userId: string): Promise<boolean>;
  abstract openPasswordReset(input: {
    userId: string;
    codeHash: string;
    expiresAt: Date;
    maxAttempts: number;
    now: Date;
    meta: RequestMeta;
  }): Promise<void>;
  abstract findPasswordResetOtp(email: string, now: Date): Promise<(PasswordResetOtp & { userId: string }) | null>;
  abstract cancelPasswordReset(resetId: string, otpId: string, now: Date): Promise<void>;
  abstract completePasswordReset(input: {
    userId: string;
    resetId: string;
    otpId: string;
    passwordHash: string;
    now: Date;
  }): Promise<void>;
  abstract replacePassword(input: { userId: string; passwordHash: string; now: Date }): Promise<void>;
  abstract listDevices(userId: string): Promise<TrustedDeviceView[]>;
  abstract revokeDevice(userId: string, deviceId: string, now: Date): Promise<boolean>;
}

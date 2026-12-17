// Purpose: List the database operations auth services may call.
// Boundary: No SQL. PrismaAuthRepository is the only implementation. Input shapes live in types/.
import { AttemptWrite, AuthUser, CompletePasswordResetInput, CountFailedInput, CreateRefreshTokenInput, CreateTrustedDeviceInput, LoginOtpRecord, OpenLoginOtpInput, OpenPasswordResetInput, OpenReset, RefreshRecord, ReplacePasswordInput, RotateRefreshInput, SessionView, TrustedDeviceView } from "../types";

export abstract class AuthRepository {
  abstract findUserByEmail(email: string): Promise<AuthUser | null>;
  abstract findUserById(id: string): Promise<AuthUser | null>;
  abstract findProfile(userId: string): Promise<SessionView>;
  // One round-trip for the request guard: live refresh family + active account + profile/permissions.
  abstract findLiveProfile(userId: string, familyId: string, now: Date): Promise<SessionView | null>;
  abstract writeAttempt(input: AttemptWrite): Promise<void>;
  abstract setFailedCount(userId: string, count: number): Promise<void>;
  abstract startCooldown(userId: string, count: number, until: Date): Promise<void>;
  abstract blockUser(userId: string, count: number, now: Date): Promise<void>;
  abstract clearFailures(userId: string): Promise<void>;
  abstract countFailedSince(input: CountFailedInput): Promise<number>;
  abstract openLoginOtp(input: OpenLoginOtpInput): Promise<string>;
  abstract findOpenLoginOtpById(id: string, now: Date): Promise<LoginOtpRecord | null>;
  abstract userCanUseSession(userId: string): Promise<boolean>;
  abstract registerWrongOtp(otpId: string): Promise<number>;
  abstract cancelLoginOtp(otpId: string, now: Date): Promise<void>;
  abstract consumeOtp(otpId: string, now: Date): Promise<void>;
  // Matches user + token hash. When browserDeviceId is set, also requires that stable browser id.
  abstract findActiveDevice(
    userId: string,
    tokenHash: string,
    now: Date,
    browserDeviceId?: string,
  ): Promise<{ id: string; deviceId: string } | null>;
  abstract touchDevice(id: string, now: Date, expiresAt: Date): Promise<void>;
  abstract createRefreshToken(input: CreateRefreshTokenInput): Promise<void>;
  // Inserts or refreshes the active (userId, deviceId) binding; rotates token_hash.
  abstract upsertTrustedDevice(input: CreateTrustedDeviceInput): Promise<void>;
  abstract findRefreshByHash(tokenHash: string): Promise<RefreshRecord | null>;
  abstract rotateRefresh(input: RotateRefreshInput): Promise<void>;
  abstract revokeFamily(familyId: string, now: Date): Promise<void>;
  abstract sessionIsLive(familyId: string, userId: string, now: Date): Promise<boolean>;
  abstract revokeAllSessions(userId: string, now: Date): Promise<void>;
  abstract userCanReset(userId: string): Promise<boolean>;
  abstract openPasswordReset(input: OpenPasswordResetInput): Promise<void>;
  abstract findPasswordResetOtp(email: string, now: Date): Promise<OpenReset | null>;
  abstract cancelPasswordReset(resetId: string, otpId: string, now: Date): Promise<void>;
  abstract completePasswordReset(input: CompletePasswordResetInput): Promise<void>;
  abstract replacePassword(input: ReplacePasswordInput): Promise<void>;
  abstract listDevices(userId: string): Promise<TrustedDeviceView[]>;
  abstract revokeDevice(userId: string, deviceId: string, now: Date): Promise<boolean>;
}

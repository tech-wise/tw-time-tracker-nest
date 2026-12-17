// Purpose: Declare the inputs that auth services pass to AuthRepository.
// Boundary: Plain data. No Prisma types. PrismaAuthRepository and AuthRepository both import these.
import { RequestMeta } from "./auth.types";

export type AttemptWrite = RequestMeta & {
  email: string;
  userId: string | null;
  succeeded: boolean;
  reason: string;
  now: Date;
  eventType: string;
  outcome: "success" | "failure";
};

export type CountFailedInput = { since: Date; ipAddress?: string; userId?: string };

export type OpenLoginOtpInput = {
  userId: string;
  codeHash: string;
  expiresAt: Date;
  maxAttempts: number;
  now: Date;
};

export type CreateRefreshTokenInput = {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  meta: RequestMeta;
};

export type CreateTrustedDeviceInput = {
  userId: string;
  // Stable browser id from tw_device_id (not the trusted_devices row id).
  deviceId: string;
  tokenHash: string;
  label: string;
  expiresAt: Date;
  now: Date;
  meta: RequestMeta;
};

export type RotateRefreshInput = CreateRefreshTokenInput & { currentId: string; now: Date };

export type OpenPasswordResetInput = OpenLoginOtpInput & { meta: RequestMeta };

export type CompletePasswordResetInput = {
  userId: string;
  resetId: string;
  otpId: string;
  passwordHash: string;
  now: Date;
};

export type ReplacePasswordInput = { userId: string; passwordHash: string; now: Date };

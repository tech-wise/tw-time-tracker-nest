// Purpose: Share auth types inside this module.
// Boundary: No Prisma models and no HTTP types. LockoutPolicy holds the thresholds, not a database row.
export type RequestMeta = {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string;
};

export type AuthUser = {
  id: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  mustChangePassword: boolean;
  failedLoginCount: number;
  cooldownUntil: Date | null;
  blockedAt: Date | null;
};

export type PermissionView = {
  slug: string;
  description: string;
};

export type SessionView = {
  mustChangePassword: boolean;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: { slug: string; name: string };
    permissions: PermissionView[];
  };
};

export type OneTimePasswordView = {
  id: string;
  purpose: "login";
  expiresAt: string;
};

export type TrustedDeviceView = {
  id: string;
  label: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  trustedAt: string;
  lastSeenAt: string;
  expiresAt: string;
};

export type LoginOtpRecord = {
  id: string;
  userId: string;
  codeHash: string;
  attemptCount: number;
  maxAttempts: number;
  expiresAt: Date;
};

export type RefreshRecord = {
  id: string;
  userId: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
};

export type PasswordResetOtp = {
  otpId: string;
  resetId: string;
  codeHash: string;
  attemptCount: number;
  maxAttempts: number;
  expiresAt: Date;
};

export class LockoutPolicy {
  constructor(
    readonly cooldownAfterFailures: number,
    readonly blockAfterFailures: number,
    readonly cooldownSeconds: number,
    readonly otpTtlMs: number,
    readonly otpMaxAttempts: number,
    readonly refreshTtlMs: number,
    readonly deviceTtlMs: number,
  ) {}
}

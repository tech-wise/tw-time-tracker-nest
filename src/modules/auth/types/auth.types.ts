// Purpose: Declare the identity, session, device, and lockout types shared across the auth module.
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
  /** Linked employee status. RESIGNED and TERMINATED cannot sign in, even if isActive is still true. */
  employmentStatus: string | null;
  mustChangePassword: boolean;
  failedLoginCount: number;
  cooldownUntil: Date | null;
  blockedAt: Date | null;
};

export type PermissionView = {
  slug: string;
  description: string;
};

export type SessionUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: { slug: string; name: string };
  permissions: PermissionView[];
};

export type SessionView = {
  mustChangePassword: boolean;
  user: SessionUser;
};

export type OneTimePasswordView = {
  id: string;
  purpose: "login";
  expiresAt: string;
};

// The 202 body of POST /login.
export type PendingSignIn = { oneTimePassword: OneTimePasswordView };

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

// A password-reset code that belongs to a known user.
export type OpenReset = PasswordResetOtp & { userId: string };

// One session: the user and the refresh family that carries it.
export type SessionRef = { userId: string; familyId: string };

// The claims read back from a verified access token.
export type AccessTokenPayload = { userId: string; sessionId: string };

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

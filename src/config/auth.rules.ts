// Purpose: Hold auth product rules (lockout and session lifetimes) that change with security policy, not with the deployment environment.
// Boundary: Change here and deploy. JWT/OTP secrets, SMTP, and cookie flags stay in the environment.
export const AUTH_RULES = {
  // Failures before a temporary cooldown starts.
  cooldownAfterFailures: 3,
  // Failures before the account is blocked.
  blockAfterFailures: 7,
  // Cooldown length after the soft limit.
  cooldownSeconds: 900,
  // Access cookie lifetime.
  accessTokenTtlSeconds: 15 * 60,
  // Refresh cookie lifetime.
  refreshTtlMs: 7 * 24 * 60 * 60 * 1000,
  // Trusted-device cookie lifetime.
  deviceTtlMs: 30 * 24 * 60 * 60 * 1000,
  // Login / reset code lifetime.
  otpTtlMs: 10 * 60 * 1000,
  // Wrong codes allowed per issued OTP.
  otpMaxAttempts: 5,
} satisfies {
  cooldownAfterFailures: number;
  blockAfterFailures: number;
  cooldownSeconds: number;
  accessTokenTtlSeconds: number;
  refreshTtlMs: number;
  deviceTtlMs: number;
  otpTtlMs: number;
  otpMaxAttempts: number;
};

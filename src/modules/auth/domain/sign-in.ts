// Purpose: Decide whether a sign-in is refused, cooled down, or blocked.
// Boundary: No database and no HTTP. Callers perform the writes.
import { AuthUser, LockoutPolicy } from "./auth.types";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type SignInRefusal =
  | { kind: "blocked" }
  | { kind: "inactive" }
  | { kind: "cooldown"; retryAfterSeconds: number };

// Null means the password may be checked. Cooldown is included so the counter is not touched.
export function signInRefusal(user: AuthUser, now: Date): SignInRefusal | null {
  if (user.blockedAt) {
    return { kind: "blocked" };
  }
  if (!user.isActive) {
    return { kind: "inactive" };
  }
  if (user.cooldownUntil && user.cooldownUntil.getTime() > now.getTime()) {
    const retryAfterSeconds = Math.ceil((user.cooldownUntil.getTime() - now.getTime()) / 1000);
    return { kind: "cooldown", retryAfterSeconds };
  }
  return null;
}

export type FailedPasswordAction =
  | { kind: "block"; failedLoginCount: number }
  | { kind: "cooldown"; failedLoginCount: number; cooldownUntil: Date; retryAfterSeconds: number }
  | { kind: "reject"; failedLoginCount: number };

export function failedPasswordAction(user: AuthUser, policy: LockoutPolicy, now: Date): FailedPasswordAction {
  const failedLoginCount = user.failedLoginCount + 1;
  if (failedLoginCount >= policy.blockAfterFailures) {
    return { kind: "block", failedLoginCount };
  }
  // Only the failure that first reaches the threshold starts a cooldown. Later failures count up toward a block.
  const startsCooldown = failedLoginCount >= policy.cooldownAfterFailures && user.failedLoginCount < policy.cooldownAfterFailures;
  if (startsCooldown) {
    return {
      kind: "cooldown",
      failedLoginCount,
      cooldownUntil: new Date(now.getTime() + policy.cooldownSeconds * 1000),
      retryAfterSeconds: policy.cooldownSeconds,
    };
  }
  return { kind: "reject", failedLoginCount };
}

// True when this wrong code is the last one allowed.
export function codeAttemptsExhausted(attemptCount: number, maxAttempts: number): boolean {
  return attemptCount >= maxAttempts;
}

export function minutesFromMs(durationMs: number): number {
  return Math.round(durationMs / 60_000);
}

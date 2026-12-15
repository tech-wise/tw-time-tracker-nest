// Purpose: An unused copy of the lockout decisions.
// Boundary: Nothing calls this file. Login uses sign-in.ts.
import { AuthUser, LockoutPolicy } from "./auth.types";

export type SignInBlock =
  | { kind: "blocked" }
  | { kind: "inactive" }
  | { kind: "cooldown"; retryAfterSeconds: number };

export type WrongPasswordEffect =
  | { kind: "block"; failures: number }
  | { kind: "cooldown"; failures: number; until: Date; retryAfterSeconds: number }
  | { kind: "count"; failures: number };

export function signInBlock(user: AuthUser, now: Date): SignInBlock | null {
  if (user.blockedAt) {
    return { kind: "blocked" };
  }
  if (!user.isActive) {
    return { kind: "inactive" };
  }
  if (user.cooldownUntil && user.cooldownUntil > now) {
    const retryAfterSeconds = Math.ceil((user.cooldownUntil.getTime() - now.getTime()) / 1000);
    return { kind: "cooldown", retryAfterSeconds };
  }
  return null;
}

export function wrongPasswordEffect(user: AuthUser, policy: LockoutPolicy, now: Date): WrongPasswordEffect {
  const failures = user.failedLoginCount + 1;
  if (failures >= policy.blockAfterFailures) {
    return { kind: "block", failures };
  }
  const crossingCooldown = failures >= policy.cooldownAfterFailures && user.failedLoginCount < policy.cooldownAfterFailures;
  if (crossingCooldown) {
    return {
      kind: "cooldown",
      failures,
      until: new Date(now.getTime() + policy.cooldownSeconds * 1000),
      retryAfterSeconds: policy.cooldownSeconds,
    };
  }
  return { kind: "count", failures };
}

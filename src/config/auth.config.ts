// Purpose: Read auth secrets and infrastructure from the environment; lockout and session lifetimes come from auth.rules.
// Boundary: Secrets shorter than 32 characters stop the process. Business lockout numbers are not in .env.
import { registerAs } from "@nestjs/config";
import { AUTH_RULES } from "./auth.rules";

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function requiredSecret(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 32) {
    throw new Error(`${name} must be at least 32 characters`);
  }
  return value;
}

// The fixed login code of the development environment. It contains the digits 0 and 1, which the generated codes never use, so it cannot equal a real code.
const DEVELOPMENT_OTP_BYPASS_CODE = "123456";

// On only when NODE_ENV is exactly "development". An unset, "production", "test", or any other value leaves it off.
function readOtpBypassCode(): string | null {
  return process.env.NODE_ENV === "development" ? DEVELOPMENT_OTP_BYPASS_CODE : null;
}

export const authConfig = registerAs("auth", () => ({
  cooldownAfterFailures: AUTH_RULES.cooldownAfterFailures,
  blockAfterFailures: AUTH_RULES.blockAfterFailures,
  cooldownSeconds: AUTH_RULES.cooldownSeconds,
  accessTokenTtlSeconds: AUTH_RULES.accessTokenTtlSeconds,
  refreshTtlMs: AUTH_RULES.refreshTtlMs,
  deviceTtlMs: AUTH_RULES.deviceTtlMs,
  otpTtlMs: AUTH_RULES.otpTtlMs,
  otpMaxAttempts: AUTH_RULES.otpMaxAttempts,
  jwtAccessSecret: requiredSecret("JWT_ACCESS_SECRET"),
  otpHmacSecret: requiredSecret("OTP_HMAC_SECRET"),
  otpBypassCode: readOtpBypassCode(),
  cookieSecure: process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true",
  smtpHost: process.env.SMTP_HOST ?? "host.docker.internal",
  smtpPort: readPositiveInt("SMTP_PORT", 1025),
  smtpUser: process.env.SMTP_USER?.trim(),
  smtpAppPassword: process.env.SMTP_APP_PASSWORD?.replace(/\s/g, ""),
  smtpFrom: process.env.SMTP_FROM ?? "noreply@tw.local",
  appPublicUrl: (process.env.APP_PUBLIC_URL ?? (process.env.FRONTEND_URL ?? process.env.CORS_ORIGIN)?.split(",")[0]?.trim() ?? "http://localhost:5173").replace(/\/$/, ""),
}));

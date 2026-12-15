// Purpose: Read auth settings from the environment once at startup.
// Boundary: Secrets shorter than 32 characters stop the process. Lockout numbers are not stored in the database.
import { registerAs } from "@nestjs/config";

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

export const authConfig = registerAs("auth", () => ({
  cooldownAfterFailures: readPositiveInt("AUTH_COOLDOWN_AFTER_FAILURES", 3),
  blockAfterFailures: readPositiveInt("AUTH_BLOCK_AFTER_FAILURES", 7),
  cooldownSeconds: readPositiveInt("AUTH_COOLDOWN_SECONDS", 900),
  accessTokenTtlSeconds: 15 * 60,
  refreshTtlMs: 7 * 24 * 60 * 60 * 1000,
  deviceTtlMs: 30 * 24 * 60 * 60 * 1000,
  otpTtlMs: 10 * 60 * 1000,
  otpMaxAttempts: 5,
  jwtAccessSecret: requiredSecret("JWT_ACCESS_SECRET"),
  otpHmacSecret: requiredSecret("OTP_HMAC_SECRET"),
  cookieSecure: process.env.COOKIE_SECURE === "true",
  smtpHost: process.env.SMTP_HOST ?? "host.docker.internal",
  smtpPort: readPositiveInt("SMTP_PORT", 1025),
  smtpFrom: process.env.SMTP_FROM ?? "noreply@tw.local",
  appPublicUrl: (process.env.APP_PUBLIC_URL ?? process.env.CORS_ORIGIN?.split(",")[0] ?? "http://localhost:5173").replace(/\/$/, ""),
}));

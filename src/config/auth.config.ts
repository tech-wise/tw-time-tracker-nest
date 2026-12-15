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

export const authConfig = registerAs("auth", () => ({
  cooldownAfterFailures: readPositiveInt("AUTH_COOLDOWN_AFTER_FAILURES", 3),
  blockAfterFailures: readPositiveInt("AUTH_BLOCK_AFTER_FAILURES", 7),
  cooldownSeconds: readPositiveInt("AUTH_COOLDOWN_SECONDS", 900),
}));

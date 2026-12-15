// Purpose: Cover the rule that the development login code bypass is on only when NODE_ENV is exactly "development".
// Boundary: Sets and restores process.env. No database and no HTTP.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { authConfig } from "./auth.config";

const saved = { ...process.env };

function bypassFor(nodeEnv: string | undefined): string | null {
  process.env.JWT_ACCESS_SECRET = "a".repeat(32);
  process.env.OTP_HMAC_SECRET = "b".repeat(32);
  if (nodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = nodeEnv;
  }
  return authConfig().otpBypassCode;
}

describe("authConfig otpBypassCode", () => {
  afterEach(() => {
    process.env = { ...saved };
  });

  it("is 123456 in development", () => {
    assert.equal(bypassFor("development"), "123456");
  });

  it("is off in production, in test, in staging, and when NODE_ENV is unset", () => {
    for (const value of ["production", "test", "staging", "Development", "", undefined]) {
      assert.equal(bypassFor(value), null, `NODE_ENV=${String(value)}`);
    }
  });
});

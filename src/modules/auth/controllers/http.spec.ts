// Purpose: Cover the session cookie options and the logout cookie clearing.
// Boundary: Cookie options are read from a stub response. No HTTP and no PostgreSQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Response } from "express";
import { BROWSER_DEVICE_ID_MAX_AGE_MS, DEVICE_VAULT_MAX_AGE_MS, clearSessionCookies, setSessionCookies } from "./http";

describe("clearSessionCookies", () => {
  it("expires tw_access and tw_refresh with the options used to set them and keeps tw_device cookies", () => {
    const cleared: { name: string; options: Record<string, unknown> }[] = [];
    const res = { clearCookie: (name: string, options: Record<string, unknown>) => cleared.push({ name, options }) } as unknown as Response;
    clearSessionCookies(res, true);
    const byName = new Map(cleared.map((entry) => [entry.name, entry.options]));
    assert.deepEqual(byName.get("tw_access"), { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    assert.deepEqual(byName.get("tw_refresh"), { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    assert.equal(byName.has("tw_device"), false);
    assert.equal(byName.has("tw_device_id"), false);
    assert.equal(cleared.length, 2);
  });
});

describe("setSessionCookies", () => {
  function setCookies(
    tokens: { deviceToken?: string; deviceId?: string },
    secure = false,
  ): Map<string, { value: string; options: Record<string, unknown> }> {
    const set = new Map<string, { value: string; options: Record<string, unknown> }>();
    const res = { cookie: (name: string, value: string, options: Record<string, unknown>) => set.set(name, { value, options }) } as unknown as Response;
    setSessionCookies(res, { accessToken: "a", refreshToken: "r", ...tokens }, secure);
    return set;
  }

  it("sets tw_device and tw_device_id when both are present", () => {
    const withDevice = setCookies({ deviceToken: "vault", deviceId: "browser-1" });
    assert.deepEqual(withDevice.get("tw_device"), {
      value: "vault",
      options: { httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: DEVICE_VAULT_MAX_AGE_MS },
    });
    assert.deepEqual(withDevice.get("tw_device_id"), {
      value: "browser-1",
      options: { httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: BROWSER_DEVICE_ID_MAX_AGE_MS },
    });
    assert.equal(setCookies({}).has("tw_device"), false);
    assert.equal(setCookies({}).has("tw_device_id"), false);
  });
});

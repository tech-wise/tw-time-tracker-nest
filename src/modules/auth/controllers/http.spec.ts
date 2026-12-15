// Purpose: Cover the session cookie options and the logout cookie clearing.
// Boundary: Cookie options are read from a stub response. No HTTP and no PostgreSQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Response } from "express";
import { clearSessionCookies, setSessionCookies } from "./http";

describe("clearSessionCookies", () => {
  it("expires tw_access and tw_refresh with the options used to set them and keeps tw_device", () => {
    const cleared: { name: string; options: Record<string, unknown> }[] = [];
    const res = { clearCookie: (name: string, options: Record<string, unknown>) => cleared.push({ name, options }) } as unknown as Response;
    clearSessionCookies(res, true);
    const byName = new Map(cleared.map((entry) => [entry.name, entry.options]));
    assert.deepEqual(byName.get("tw_access"), { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    assert.deepEqual(byName.get("tw_refresh"), { httpOnly: true, secure: true, sameSite: "lax", path: "/api/v1" });
    assert.equal(byName.has("tw_device"), false);
    assert.equal(cleared.length, 2);
  });
});

describe("setSessionCookies", () => {
  function setCookies(tokens: { deviceToken?: string }, secure = false): Map<string, { value: string; options: Record<string, unknown> }> {
    const set = new Map<string, { value: string; options: Record<string, unknown> }>();
    const res = { cookie: (name: string, value: string, options: Record<string, unknown>) => set.set(name, { value, options }) } as unknown as Response;
    setSessionCookies(res, { accessToken: "a", refreshToken: "r", ...tokens }, secure);
    return set;
  }

  it("sets tw_device for 30 days on /api/v1 only when a device token is present", () => {
    const withDevice = setCookies({ deviceToken: "d" });
    assert.deepEqual(withDevice.get("tw_device"), {
      value: "d",
      options: { httpOnly: true, secure: false, sameSite: "lax", path: "/api/v1", maxAge: 30 * 24 * 60 * 60 * 1000 },
    });
    assert.equal(setCookies({}).has("tw_device"), false);
  });
});

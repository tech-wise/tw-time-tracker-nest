// Purpose: Cover the access-token guard, the session cookie options, and the logout cookie clearing without HTTP or PostgreSQL.
// Boundary: Repository, crypto, and clock are fakes. Cookie options are read from a stub response.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExecutionContext } from "@nestjs/common";
import type { Request, Response } from "express";
import { UnauthenticatedError } from "../domain/auth.errors";
import { AuthRepository } from "../domain/auth.repository";
import { AuthCrypto, Clock } from "../domain/ports";
import { AuthGuard, clearSessionCookies, setSessionCookies } from "./http";

const now = new Date("2026-12-15T00:00:00.000Z");

type Profile = { mustChangePassword: boolean; user: { id: string } };

function repository(options: { live: boolean; active?: boolean }): AuthRepository {
  const calls: string[] = [];
  const fake = {
    calls,
    sessionIsLive: (familyId: string, userId: string) => {
      calls.push(`live:${familyId}:${userId}`);
      return Promise.resolve(options.live);
    },
    userCanUseSession: () => Promise.resolve(options.active ?? true),
    findProfile: (userId: string): Promise<Profile> => Promise.resolve({ mustChangePassword: false, user: { id: userId } }),
  };
  return fake as unknown as AuthRepository;
}

function crypto(): AuthCrypto {
  const fake = {
    readAccessToken: (token: string) => {
      const [userId, sessionId] = token.split("|");
      return userId && sessionId ? { userId, sessionId } : null;
    },
  };
  return fake as unknown as AuthCrypto;
}

const clock = { now: () => now } as Clock;

function context(headers: { cookie?: string; authorization?: string }): { ctx: ExecutionContext; request: Request & { auth?: unknown } } {
  const request = {
    originalUrl: "/api/v1/session",
    cookies: headers.cookie ? { tw_access: headers.cookie } : {},
    header: (name: string) => (name === "authorization" ? headers.authorization : undefined),
  } as unknown as Request & { auth?: unknown };
  const handler = () => undefined;
  class Controller {}
  const ctx = {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { ctx, request };
}

describe("AuthGuard", () => {
  it("lets a request through while its session is live", async () => {
    const guard = new AuthGuard(crypto(), repository({ live: true }), clock);
    const { ctx, request } = context({ cookie: "user-1|family-1" });
    assert.equal(await guard.canActivate(ctx), true);
    assert.equal((request.auth as Profile).user.id, "user-1");
  });

  it("returns 401 once the session family has no live refresh token", async () => {
    const guard = new AuthGuard(crypto(), repository({ live: false }), clock);
    await assert.rejects(() => guard.canActivate(context({ cookie: "user-1|family-1" }).ctx), UnauthenticatedError);
  });

  it("applies the same session check to the Bearer header", async () => {
    const live = new AuthGuard(crypto(), repository({ live: true }), clock);
    const ended = new AuthGuard(crypto(), repository({ live: false }), clock);
    assert.equal(await live.canActivate(context({ authorization: "Bearer user-1|family-1" }).ctx), true);
    await assert.rejects(() => ended.canActivate(context({ authorization: "Bearer user-1|family-1" }).ctx), UnauthenticatedError);
  });

  it("returns 401 for a token without a session id", async () => {
    const guard = new AuthGuard(crypto(), repository({ live: true }), clock);
    await assert.rejects(() => guard.canActivate(context({ cookie: "user-1" }).ctx), UnauthenticatedError);
  });

  it("returns 401 when the account cannot use a session", async () => {
    const guard = new AuthGuard(crypto(), repository({ live: true, active: false }), clock);
    await assert.rejects(() => guard.canActivate(context({ cookie: "user-1|family-1" }).ctx), UnauthenticatedError);
  });

  it("returns 401 when no token is sent", async () => {
    const guard = new AuthGuard(crypto(), repository({ live: true }), clock);
    await assert.rejects(() => guard.canActivate(context({}).ctx), UnauthenticatedError);
  });
});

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

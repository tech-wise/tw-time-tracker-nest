// Purpose: Cover the access-token guard: live sessions, revoked sessions, and the Bearer fallback.
// Boundary: Repository, crypto, and clock are fakes. No HTTP and no PostgreSQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UnauthenticatedError } from "../errors/auth.errors";
import { AuthGuard } from "./auth.guard";
import { clock, context, crypto, Profile, repository } from "./auth-guard-test-support";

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

// Purpose: Cover logout and refresh rotation against the session family rules without PostgreSQL.
// Boundary: Repository, crypto, and log are in-memory fakes. No HTTP calls.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UnauthenticatedError } from "../errors/auth.errors";
import { AuthRepository } from "../repositories/auth.repository";
import { LockoutPolicy, RefreshRecord, RequestMeta } from "../types";
import { AuthCrypto, Clock, SecurityLog } from "../adapters/ports";
import { SessionService } from "./session.service";

const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "test", requestId: "req-1" };
const now = new Date("2026-12-15T00:00:00.000Z");

function record(overrides: Partial<RefreshRecord> = {}): RefreshRecord {
  return { id: "row-1", userId: "user-1", familyId: "family-1", expiresAt: new Date(now.getTime() + 60_000), revokedAt: null, ...overrides };
}

function build(known: Record<string, RefreshRecord>, reasons: (string | undefined)[] = [], canUseSession = true) {
  const revokedFamilies: string[] = [];
  const events: string[] = [];
  const rotated: { familyId: string }[] = [];
  const deviceRevocations: string[] = [];
  const repository = {
    revokeDevice: () => {
      deviceRevocations.push("device");
      return Promise.resolve(true);
    },
    revokeAllSessions: () => {
      deviceRevocations.push("all");
      return Promise.resolve();
    },
    findRefreshByHash: (hash: string) => Promise.resolve(known[hash] ?? null),
    revokeFamily: (familyId: string) => {
      revokedFamilies.push(familyId);
      return Promise.resolve();
    },
    userCanUseSession: () => Promise.resolve(canUseSession),
    rotateRefresh: (input: { familyId: string }) => {
      rotated.push(input);
      return Promise.resolve();
    },
  } as unknown as AuthRepository;
  const crypto = {
    sha256: (value: string) => `sha:${value}`,
    randomToken: () => "new-refresh",
    accessToken: (userId: string, sessionId: string) => `access:${userId}:${sessionId}`,
    readAccessToken: (token: string) => {
      const [kind, userId, sessionId] = token.split(":");
      return kind === "access" && userId && sessionId ? { userId, sessionId } : null;
    },
  } as unknown as AuthCrypto;
  const clock = { now: () => now } as Clock;
  const security = {
    write: (notice: { eventType: string; reason?: string }) => {
      events.push(notice.eventType);
      if (notice.eventType === "refresh_failed") {
        reasons.push(notice.reason);
      }
    },
  } as unknown as SecurityLog;
  const policy = new LockoutPolicy(3, 7, 900, 600_000, 5, 604_800_000, 2_592_000_000);
  return { service: new SessionService(repository, crypto, clock, security, policy), revokedFamilies, events, rotated, deviceRevocations };
}

describe("SessionService.logout", () => {
  it("revokes the whole family of the presented refresh token", async () => {
    const { service, revokedFamilies, events } = build({ "sha:refresh-1": record() });
    await service.logout("refresh-1", undefined, meta);
    assert.deepEqual(revokedFamilies, ["family-1"]);
    assert.deepEqual(events, ["logout"]);
  });

  it("leaves trusted devices in place", async () => {
    const { service, deviceRevocations } = build({ "sha:refresh-1": record() });
    await service.logout("refresh-1", "access:user-1:family-9", meta);
    assert.deepEqual(deviceRevocations, []);
  });

  it("uses the access token session id when the refresh cookie is missing", async () => {
    const { service, revokedFamilies } = build({});
    await service.logout(undefined, "access:user-1:family-9", meta);
    assert.deepEqual(revokedFamilies, ["family-9"]);
  });

  it("uses the access token session id when the refresh cookie is stale", async () => {
    const { service, revokedFamilies } = build({});
    await service.logout("stale", "access:user-1:family-9", meta);
    assert.deepEqual(revokedFamilies, ["family-9"]);
  });

  it("revokes both families when the cookies name different sessions", async () => {
    const { service, revokedFamilies } = build({ "sha:refresh-1": record() });
    await service.logout("refresh-1", "access:user-1:family-9", meta);
    assert.deepEqual(revokedFamilies, ["family-1", "family-9"]);
  });

  it("succeeds without any usable cookie", async () => {
    const { service, revokedFamilies, events } = build({});
    await service.logout(undefined, undefined, meta);
    await service.logout("stale", "not-a-token", meta);
    assert.deepEqual(revokedFamilies, []);
    assert.deepEqual(events, []);
  });
});

describe("SessionService.refresh", () => {
  it("keeps the family and carries it in the new access token", async () => {
    const { service, rotated } = build({ "sha:refresh-1": record() });
    const tokens = await service.refresh("refresh-1", meta);
    assert.equal(tokens.accessToken, "access:user-1:family-1");
    assert.deepEqual(rotated.map((entry) => entry.familyId), ["family-1"]);
  });

  it("logs refresh_failed with a reason when the cookie is missing, unknown, or expired", async () => {
    const reasons: (string | undefined)[] = [];
    const { service } = build({ "sha:old": record({ expiresAt: new Date(now.getTime() - 1) }) }, reasons);
    await assert.rejects(() => service.refresh(undefined, meta), UnauthenticatedError);
    await assert.rejects(() => service.refresh("nope", meta), UnauthenticatedError);
    await assert.rejects(() => service.refresh("old", meta), UnauthenticatedError);
    assert.deepEqual(reasons, ["missing_cookie", "unknown_token", "expired"]);
  });

  it("returns 401 for a refresh token that logout revoked and ends its family", async () => {
    const { service, revokedFamilies } = build({ "sha:refresh-1": record({ revokedAt: now }) });
    await assert.rejects(() => service.refresh("refresh-1", meta), UnauthenticatedError);
    assert.deepEqual(revokedFamilies, ["family-1"]);
  });

  it("returns 401 when the account can no longer use a session", async () => {
    const reasons: (string | undefined)[] = [];
    const { service, rotated } = build({ "sha:refresh-1": record() }, reasons, false);
    await assert.rejects(() => service.refresh("refresh-1", meta), UnauthenticatedError);
    assert.deepEqual(reasons, ["account_unavailable"]);
    assert.deepEqual(rotated, []);
  });
});

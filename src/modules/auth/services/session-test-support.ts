// Purpose: Shared in-memory session fakes for SessionService specs.
// Boundary: Stands in for PostgreSQL, crypto, the clock, and the security log. No HTTP.
import { AuthRepository } from "../repositories/auth.repository";
import { LockoutPolicy, RefreshRecord, RequestMeta } from "../types";
import { AuthCrypto, Clock, SecurityLog } from "../adapters/ports";
import { SessionService } from "./session.service";

export const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "test", requestId: "req-1" };
export const now = new Date("2026-12-15T00:00:00.000Z");

export function record(overrides: Partial<RefreshRecord> = {}): RefreshRecord {
  return { id: "row-1", userId: "user-1", familyId: "family-1", expiresAt: new Date(now.getTime() + 60_000), revokedAt: null, ...overrides };
}

export function build(known: Record<string, RefreshRecord>, reasons: (string | undefined)[] = [], canUseSession = true) {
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

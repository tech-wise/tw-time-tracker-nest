// Purpose: Read the session, rotate refresh tokens, sign out, and manage trusted devices.
// Boundary: Does not issue the first session. A reused refresh token revokes its whole family. Logout revokes the whole family too.
import { Injectable } from "@nestjs/common";
import { AuthRepository } from "../repositories/auth.repository";
import { UnauthenticatedError } from "../errors/auth.errors";
import { LockoutPolicy, RefreshRecord, RequestMeta, SessionRef, SessionTokens, SessionView, TrustedDeviceView } from "../types";
import { AuthCrypto, Clock, SecurityLog } from "../adapters/ports";
import { securityEvent } from "./security-event";

@Injectable()
export class SessionService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly crypto: AuthCrypto,
    private readonly clock: Clock,
    private readonly security: SecurityLog,
    private readonly policy: LockoutPolicy,
  ) {}

  // Role and permissions come from the database at read time.
  async current(userId: string): Promise<SessionView> {
    return this.repository.findProfile(userId);
  }

  // Issues a new pair only for a live token. A reused token revokes the whole family instead.
  async refresh(refreshToken: string | undefined, meta: RequestMeta): Promise<SessionTokens> {
    const current = await this.liveRefreshToken(refreshToken, meta);
    const now = this.clock.now();
    await this.rejectReusedToken(current, now, meta);
    await this.rejectExpiredSession(current, now, meta);
    return this.rotate(current, now, meta);
  }

  // Logout ends the whole refresh family named by the refresh cookie and by the access token's sid, so a missing or stale refresh cookie still ends the session.
  async logout(refreshToken: string | undefined, accessToken: string | undefined, meta: RequestMeta): Promise<void> {
    const now = this.clock.now();
    const sessions = await this.sessionsToEnd(refreshToken, accessToken);
    // Already signed out, or no usable cookie: still a success so the client can clear its state.
    if (sessions.length === 0) {
      return;
    }
    for (const session of sessions) {
      await this.repository.revokeFamily(session.familyId, now);
    }
    this.security.write(securityEvent("logout", "success", sessions[0]!.userId, meta));
  }

  // Device token hashes are not part of this list.
  async listDevices(userId: string): Promise<TrustedDeviceView[]> {
    return this.repository.listDevices(userId);
  }

  // Revoking a device that is already gone is still a success.
  async revokeDevice(userId: string, deviceId: string, meta: RequestMeta): Promise<void> {
    const revoked = await this.repository.revokeDevice(userId, deviceId, this.clock.now());
    if (!revoked) {
      return;
    }
    this.security.write(securityEvent("device_revoked", "success", userId, meta));
  }

  // The cookie value is hashed before lookup. The raw token is never stored.
  private async liveRefreshToken(refreshToken: string | undefined, meta: RequestMeta): Promise<RefreshRecord> {
    if (!refreshToken) {
      this.refuseRefresh(null, meta, "missing_cookie");
    }
    const current = await this.repository.findRefreshByHash(this.crypto.sha256(refreshToken));
    if (!current) {
      this.refuseRefresh(null, meta, "unknown_token");
    }
    return current;
  }

  // Logs why a refresh was refused, then ends the request with 401. The reason never contains the token.
  private refuseRefresh(userId: string | null, meta: RequestMeta, reason: string): never {
    this.security.write(securityEvent("refresh_failed", "failure", userId, meta, false, reason));
    throw new UnauthenticatedError();
  }

  private async rejectReusedToken(current: RefreshRecord, now: Date, meta: RequestMeta): Promise<void> {
    if (!current.revokedAt) {
      return;
    }
    // A revoked token presented again means that family was copied. Revoke every token in it.
    await this.repository.revokeFamily(current.familyId, now);
    this.security.write(securityEvent("refresh_reused", "failure", current.userId, meta, true));
    throw new UnauthenticatedError();
  }

  // An expired token, or an inactive or blocked account, cannot be rotated.
  private async rejectExpiredSession(current: RefreshRecord, now: Date, meta: RequestMeta): Promise<void> {
    if (current.expiresAt <= now) {
      this.refuseRefresh(current.userId, meta, "expired");
    }
    if (!(await this.repository.userCanUseSession(current.userId))) {
      this.refuseRefresh(current.userId, meta, "account_unavailable");
    }
  }

  // The replacement stays in the same family. The presented token is marked replaced.
  private async rotate(current: RefreshRecord, now: Date, meta: RequestMeta): Promise<SessionTokens> {
    const refreshToken = this.crypto.randomToken();
    await this.repository.rotateRefresh({
      currentId: current.id,
      userId: current.userId,
      familyId: current.familyId,
      tokenHash: this.crypto.sha256(refreshToken),
      expiresAt: new Date(now.getTime() + this.policy.refreshTtlMs),
      now,
      meta,
    });
    this.security.write(securityEvent("refresh_rotated", "success", current.userId, meta));
    return { accessToken: this.crypto.accessToken(current.userId, current.familyId), refreshToken };
  }

  // Unknown, revoked, or malformed tokens are skipped instead of failing the call.
  private async sessionsToEnd(
    refreshToken: string | undefined,
    accessToken: string | undefined,
  ): Promise<SessionRef[]> {
    const found: SessionRef[] = [];
    const record = refreshToken ? await this.repository.findRefreshByHash(this.crypto.sha256(refreshToken)) : null;
    if (record) {
      found.push({ userId: record.userId, familyId: record.familyId });
    }
    const payload = accessToken ? this.crypto.readAccessToken(accessToken) : null;
    if (payload && payload.sessionId !== record?.familyId) {
      found.push({ userId: payload.userId, familyId: payload.sessionId });
    }
    return found;
  }
}

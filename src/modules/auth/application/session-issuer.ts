// Purpose: Create the access token, the refresh token, and an optional device token.
// Boundary: Returns raw token values for cookies. Only hashes are stored. Each call starts a new refresh family, and the access token carries that family id.
import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuthRepository } from "../domain/auth.repository";
import { LockoutPolicy, RequestMeta } from "../domain/auth.types";
import { AuthCrypto, Clock } from "../domain/ports";

export type SessionTokens = {
  accessToken: string;
  refreshToken: string;
};

export type IssuedSession = SessionTokens & {
  deviceToken?: string;
};

@Injectable()
export class SessionIssuer {
  constructor(
    private readonly repository: AuthRepository,
    private readonly crypto: AuthCrypto,
    private readonly clock: Clock,
    private readonly policy: LockoutPolicy,
  ) {}

  // Always returns a new access and refresh pair. A device token is added only when the caller is trusting this browser.
  async issue(userId: string, meta: RequestMeta, device?: { label: string }): Promise<IssuedSession> {
    const now = this.clock.now();
    const session = await this.issueTokens(userId, meta, now);
    if (!device) {
      return session;
    }
    const deviceToken = await this.trustDevice(userId, device.label, meta, now);
    return { ...session, deviceToken };
  }

  // Each sign-in starts a new refresh family. The raw refresh token leaves this method only to be set as a cookie.
  private async issueTokens(userId: string, meta: RequestMeta, now: Date): Promise<SessionTokens> {
    const refreshToken = this.crypto.randomToken();
    const familyId = randomUUID();
    await this.repository.createRefreshToken({
      userId,
      familyId,
      tokenHash: this.crypto.sha256(refreshToken),
      expiresAt: new Date(now.getTime() + this.policy.refreshTtlMs),
      meta,
    });
    return { accessToken: this.crypto.accessToken(userId, familyId), refreshToken };
  }

  // The device cookie value is random. The database stores its hash and a 30-day expiry from now.
  private async trustDevice(userId: string, label: string, meta: RequestMeta, now: Date): Promise<string> {
    const deviceToken = this.crypto.randomToken();
    await this.repository.createTrustedDevice({
      userId,
      tokenHash: this.crypto.sha256(deviceToken),
      label,
      expiresAt: new Date(now.getTime() + this.policy.deviceTtlMs),
      now,
      meta,
    });
    return deviceToken;
  }
}

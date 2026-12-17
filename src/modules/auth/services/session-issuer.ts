// Purpose: Create the access token, the refresh token, and an optional device trust binding.
// Boundary: Returns raw token values for cookies. Only hashes are stored. Each call starts a new refresh family, and the access token carries that family id.
import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuthRepository } from "../repositories/auth.repository";
import { IssuedSession, LockoutPolicy, RequestMeta, SessionTokens } from "../types";
import { AuthCrypto, Clock } from "../adapters/ports";
import { DeviceVault, putDeviceToken, serializeDeviceVault } from "./device-vault";

export type TrustDeviceOptions = {
  label: string;
  deviceId: string;
  existingVault: DeviceVault;
};

@Injectable()
export class SessionIssuer {
  constructor(
    private readonly repository: AuthRepository,
    private readonly crypto: AuthCrypto,
    private readonly clock: Clock,
    private readonly policy: LockoutPolicy,
  ) {}

  // Always returns a new access and refresh pair. A device token vault is added only when the caller is trusting this browser.
  async issue(userId: string, meta: RequestMeta, device?: TrustDeviceOptions): Promise<IssuedSession> {
    const now = this.clock.now();
    const session = await this.issueTokens(userId, meta, now);
    if (!device) {
      return session;
    }
    const trusted = await this.trustDevice(userId, device, meta, now);
    return { ...session, ...trusted };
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

  // Upserts (userId, deviceId), rotates the per-user secret, and merges it into the browser vault cookie.
  private async trustDevice(
    userId: string,
    device: TrustDeviceOptions,
    meta: RequestMeta,
    now: Date,
  ): Promise<{ deviceToken: string; deviceId: string }> {
    const deviceToken = this.crypto.randomToken();
    await this.repository.upsertTrustedDevice({
      userId,
      deviceId: device.deviceId,
      tokenHash: this.crypto.sha256(deviceToken),
      label: device.label,
      expiresAt: new Date(now.getTime() + this.policy.deviceTtlMs),
      now,
      meta,
    });
    const vault = putDeviceToken(device.existingVault, userId, deviceToken);
    return { deviceToken: serializeDeviceVault(vault), deviceId: device.deviceId };
  }
}

// Purpose: Cover how a verified login code stores the device label and whether tw_device is issued.
// Boundary: Repository, crypto, clock, and log are in-memory fakes. No HTTP calls and no PostgreSQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthRepository } from "../domain/auth.repository";
import { LockoutPolicy, RequestMeta } from "../domain/auth.types";
import { AuthCrypto, Clock, SecurityLog } from "../domain/ports";
import { OtpService } from "./otp.service";
import { SessionIssuer } from "./session-issuer";

const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "test", requestId: "req-1" };
const now = new Date("2026-12-15T00:00:00.000Z");

function build() {
  const trusted: { label: string }[] = [];
  const events: string[] = [];
  const repository = {
    findOpenLoginOtpById: () => Promise.resolve({ id: "otp-1", userId: "user-1", codeHash: "hash:K7M2QP", attemptCount: 0, maxAttempts: 5, expiresAt: now }),
    consumeOtp: () => Promise.resolve(),
    createRefreshToken: () => Promise.resolve(),
    createTrustedDevice: (input: { label: string }) => {
      trusted.push(input);
      return Promise.resolve();
    },
    findProfile: () => Promise.resolve({ user: { id: "user-1" } }),
  } as unknown as AuthRepository;
  const crypto = {
    hmacOtp: (code: string) => `hash:${code}`,
    sameHash: (a: string, b: string) => a === b,
    sha256: (value: string) => `sha:${value}`,
    randomToken: () => "random-token",
    accessToken: () => "access",
  } as unknown as AuthCrypto;
  const clock = { now: () => now } as Clock;
  const security = { write: (notice: { eventType: string }) => events.push(notice.eventType) } as unknown as SecurityLog;
  const policy = new LockoutPolicy(3, 7, 900, 600_000, 5, 604_800_000, 2_592_000_000);
  const sessions = new SessionIssuer(repository, crypto, clock, policy);
  return { service: new OtpService(repository, crypto, clock, security, sessions), trusted, events };
}

describe("OtpService.verify", () => {
  it("trusts the device with the derived label when trustDevice is true", async () => {
    const { service, trusted, events } = build();
    const result = await service.verify({ oneTimePasswordId: "otp-1", code: "K7M2QP", trustDevice: true, deviceLabel: "Chrome on Windows", meta });
    assert.equal(result.deviceToken, "random-token");
    assert.deepEqual(trusted.map((device) => device.label), ["Chrome on Windows"]);
    assert.deepEqual(events, ["device_trusted"]);
  });

  it("issues no device token when trustDevice is false", async () => {
    const { service, trusted, events } = build();
    const result = await service.verify({ oneTimePasswordId: "otp-1", code: "K7M2QP", trustDevice: false, deviceLabel: "Chrome on Windows", meta });
    assert.equal(result.deviceToken, undefined);
    assert.deepEqual(trusted, []);
    assert.deepEqual(events, ["otp_succeeded"]);
  });
});

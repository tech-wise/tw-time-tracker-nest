// Purpose: Cover how a verified login code stores the device label and whether tw_device is issued.
// Boundary: Repository, crypto, clock, and log are in-memory fakes. No HTTP calls and no PostgreSQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AccountInactiveError } from "../errors/auth.errors";
import { AuthRepository } from "../repositories/auth.repository";
import { LockoutPolicy, RequestMeta } from "../types";
import { DevelopmentOtpBypass } from "../adapters/development-otp-bypass";
import { AuthCrypto, Clock, SecurityLog } from "../adapters/ports";
import { OtpService } from "./otp.service";
import { SessionIssuer } from "./session-issuer";
import { parseDeviceVault } from "./device-vault";

const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "test", requestId: "req-1" };
const now = new Date("2026-12-15T00:00:00.000Z");
const browserId = "11111111-1111-4111-8111-111111111111";

function build(bypassCode: string | null = null, canUseSession = true) {
  const trusted: { label: string; deviceId: string; userId: string }[] = [];
  const events: string[] = [];
  const repository = {
    findOpenLoginOtpById: () => Promise.resolve({ id: "otp-1", userId: "user-1", codeHash: "hash:K7M2QP", attemptCount: 0, maxAttempts: 5, expiresAt: now }),
    consumeOtp: () => Promise.resolve(),
    registerWrongOtp: () => Promise.resolve(1),
    userCanUseSession: () => Promise.resolve(canUseSession),
    createRefreshToken: () => Promise.resolve(),
    upsertTrustedDevice: (input: { label: string; deviceId: string; userId: string }) => {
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
  return { service: new OtpService(repository, crypto, clock, security, sessions, new DevelopmentOtpBypass(bypassCode)), trusted, events };
}

const baseVerify = {
  oneTimePasswordId: "otp-1",
  code: "K7M2QP",
  deviceLabel: "Chrome on Windows",
  deviceId: browserId,
  deviceVault: {} as Record<string, string>,
  meta,
};

describe("OtpService.verify", () => {
  it("trusts the device with the derived label when trustDevice is true", async () => {
    const { service, trusted, events } = build();
    const result = await service.verify({ ...baseVerify, trustDevice: true });
    assert.equal(result.deviceId, browserId);
    assert.ok(result.deviceToken);
    assert.equal(parseDeviceVault(result.deviceToken)["user-1"], "random-token");
    assert.deepEqual(
      trusted.map((device) => ({ label: device.label, deviceId: device.deviceId })),
      [{ label: "Chrome on Windows", deviceId: browserId }],
    );
    assert.deepEqual(events, ["device_trusted"]);
  });

  it("keeps another user's vault entry when trusting a second account on the same browser", async () => {
    const { service, trusted } = build();
    const result = await service.verify({
      ...baseVerify,
      trustDevice: true,
      deviceVault: { "user-other": "other-secret" },
    });
    const vault = parseDeviceVault(result.deviceToken);
    assert.equal(vault["user-other"], "other-secret");
    assert.equal(vault["user-1"], "random-token");
    assert.equal(trusted.length, 1);
  });

  it("refuses to open a session when the account can no longer sign in", async () => {
    const { service } = build(null, false);
    await assert.rejects(() => service.verify({ ...baseVerify, trustDevice: false }), AccountInactiveError);
  });

  it("issues no device vault when trustDevice is false", async () => {
    const { service, trusted, events } = build();
    const result = await service.verify({ ...baseVerify, trustDevice: false });
    assert.equal(result.deviceToken, undefined);
    assert.equal(result.deviceId, browserId);
    assert.deepEqual(trusted, []);
    assert.deepEqual(events, ["otp_succeeded"]);
  });
});

describe("OtpService.verify with the development bypass", () => {
  it("accepts the bypass code for an open code when the bypass is on", async () => {
    const { service, events } = build("123456");
    const result = await service.verify({ ...baseVerify, code: "123456", trustDevice: false });
    assert.equal(result.session.user.id, "user-1");
    assert.deepEqual(events, ["otp_succeeded"]);
  });

  it("rejects the bypass code when the bypass is off", async () => {
    const { service } = build(null);
    await assert.rejects(service.verify({ ...baseVerify, code: "123456", trustDevice: false }));
  });

  it("still accepts the real code and rejects any other wrong code when the bypass is on", async () => {
    const { service, events } = build("123456");
    await service.verify({ ...baseVerify, trustDevice: false });
    await assert.rejects(service.verify({ ...baseVerify, code: "654321", trustDevice: false }));
    assert.deepEqual(events, ["otp_succeeded", "otp_failed"]);
  });
});

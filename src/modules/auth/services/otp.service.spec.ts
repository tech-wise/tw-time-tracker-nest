// Purpose: Cover how a verified login code stores the device label and whether tw_device is issued.
// Boundary: Repository, crypto, clock, and log are in-memory fakes. No HTTP calls and no PostgreSQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AccountInactiveError } from "../errors/auth.errors";
import { parseDeviceVault } from "./device-vault";
import { baseVerify, browserId, build } from "./otp-test-support";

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

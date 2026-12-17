// Purpose: Cover multi-account tw_device vault encode/decode and legacy bare tokens.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBrowserDeviceId, legacyDeviceToken, parseDeviceVault, putDeviceToken, serializeDeviceVault } from "./device-vault";

describe("device vault", () => {
  it("round-trips several user secrets and keeps putDeviceToken merges", () => {
    const vault = putDeviceToken(putDeviceToken({}, "user-a", "tok-a"), "user-b", "tok-b");
    const raw = serializeDeviceVault(vault);
    assert.deepEqual(parseDeviceVault(raw), { "user-a": "tok-a", "user-b": "tok-b" });
    assert.equal(legacyDeviceToken(raw), null);
  });

  it("treats a bare pre-vault cookie as a legacy token", () => {
    assert.equal(legacyDeviceToken("legacy-device-secret-value"), "legacy-device-secret-value");
    assert.deepEqual(parseDeviceVault("legacy-device-secret-value"), {});
  });

  it("accepts UUID browser ids", () => {
    assert.equal(isBrowserDeviceId("11111111-1111-4111-8111-111111111111"), true);
    assert.equal(isBrowserDeviceId("not-a-uuid"), false);
  });
});

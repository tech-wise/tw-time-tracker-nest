// Purpose: Cover the device cutoffs: late in, early out, short span leave, and a full day.
// Boundary: Pure rules. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveDeviceStatus, DeviceAttendanceRules } from "./device-status";

const rules: DeviceAttendanceRules = {
  lateAfterMinutes: 9 * 60 + 15,
  earlyLeaveBeforeMinutes: 18 * 60,
  minDurationMinutes: 120,
};

describe("deriveDeviceStatus", () => {
  it("marks a timely check-in as full on-site until checkout", () => {
    assert.equal(deriveDeviceStatus(9 * 60 + 15, null, rules), "FULL_ONSITE");
  });

  it("marks a check-in after 09:15 as half on-site until checkout", () => {
    assert.equal(deriveDeviceStatus(9 * 60 + 16, null, rules), "HALF_ONSITE");
    assert.equal(deriveDeviceStatus(9 * 60 + 15, null, rules), "FULL_ONSITE");
  });

  it("marks a span of at most two hours as leave", () => {
    assert.equal(deriveDeviceStatus(9 * 60, 11 * 60, rules), "LEAVE");
    assert.equal(deriveDeviceStatus(9 * 60, 18 * 60, rules), "FULL_ONSITE");
  });

  it("marks an out before 18:00 as half on-site when the span is long enough", () => {
    assert.equal(deriveDeviceStatus(9 * 60, 17 * 60 + 59, rules), "HALF_ONSITE");
    assert.equal(deriveDeviceStatus(9 * 60, 18 * 60, rules), "FULL_ONSITE");
  });

  it("marks a late in with a long day as half on-site", () => {
    assert.equal(deriveDeviceStatus(9 * 60 + 30, 18 * 60, rules), "HALF_ONSITE");
  });

  it("prefers leave over half when the span is short and late", () => {
    assert.equal(deriveDeviceStatus(12 * 60, 13 * 60, rules), "LEAVE");
  });
});

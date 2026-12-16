// Purpose: Cover the device cutoffs: late in, early out, short span leave, and a full day.
// Boundary: Pure rules. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveDeviceStatus, DeviceAttendanceRules } from "./device-status";

const rules: DeviceAttendanceRules = {
  lateAfterMinutes: 9 * 60,
  earlyLeaveBeforeMinutes: 18 * 60,
  minDurationMinutes: 120,
};

describe("deriveDeviceStatus", () => {
  it("marks a timely check-in as present until checkout", () => {
    assert.equal(deriveDeviceStatus(9 * 60, null, rules), "PRESENT");
  });

  it("marks a check-in after 09:00 as half day until checkout", () => {
    assert.equal(deriveDeviceStatus(9 * 60 + 1, null, rules), "HALF_DAY");
    assert.equal(deriveDeviceStatus(9 * 60, null, rules), "PRESENT");
  });

  it("marks a span of at most two hours as leave", () => {
    assert.equal(deriveDeviceStatus(9 * 60, 11 * 60, rules), "LEAVE");
    assert.equal(deriveDeviceStatus(9 * 60, 18 * 60, rules), "PRESENT");
  });

  it("marks an out before 18:00 as half day when the span is long enough", () => {
    assert.equal(deriveDeviceStatus(9 * 60, 17 * 60 + 59, rules), "HALF_DAY");
    assert.equal(deriveDeviceStatus(9 * 60, 18 * 60, rules), "PRESENT");
  });

  it("marks a late in with a long day as half day", () => {
    assert.equal(deriveDeviceStatus(9 * 60 + 30, 18 * 60, rules), "HALF_DAY");
  });

  it("prefers leave over half day when the span is short and late", () => {
    assert.equal(deriveDeviceStatus(12 * 60, 13 * 60, rules), "LEAVE");
  });
});

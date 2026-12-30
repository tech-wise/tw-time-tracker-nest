// Purpose: Cover the device cutoffs: check-in-only days, duration bands for leave, half day, and full day.
// Boundary: Pure rules on the Asia/Karachi wall clock. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveDeviceStatus, DeviceAttendanceRules, durationTierForManualStatus, durationTierFromDeviceStatus } from "./device-status";

const rules: DeviceAttendanceRules = {
  halfDayMinHours: 3,
  fullDayMinHours: 6,
  lateArrivalAfter: "11:00",
};
const karachi = (time: string) => new Date(`2026-12-15T${time.length === 5 ? `${time}:00` : time}+05:00`);
const status = (checkIn: string, checkOut: string | null = null) =>
  deriveDeviceStatus(karachi(checkIn), checkOut ? karachi(checkOut) : null, "Asia/Karachi", rules);

describe("deriveDeviceStatus", () => {
  it("uses the 11:00 arrival cutoff while there is no check-out", () => {
    assert.equal(status("09:30"), "FULL_ONSITE");
    assert.equal(status("11:00"), "FULL_ONSITE");
    assert.equal(status("11:00:01"), "HALF_ONSITE");
  });

  it("marks a span shorter than three hours as leave", () => {
    assert.equal(status("09:00", "11:00"), "LEAVE");
    assert.equal(status("09:00", "11:59:59"), "LEAVE");
    assert.equal(status("12:00", "14:00"), "LEAVE");
  });

  it("marks a span from three hours up to just under six hours as half on-site", () => {
    assert.equal(status("09:00", "12:00"), "HALF_ONSITE");
    assert.equal(status("09:00", "14:59:59"), "HALF_ONSITE");
  });

  it("marks a span of six hours or more as full on-site regardless of wall-clock arrival", () => {
    assert.equal(status("09:00", "15:00"), "FULL_ONSITE");
    assert.equal(status("11:30", "17:30"), "FULL_ONSITE");
    assert.equal(status("14:00", "20:00"), "FULL_ONSITE");
  });

  it("follows changed rule values", () => {
    const changed = { ...rules, lateArrivalAfter: "10:00", halfDayMinHours: 2, fullDayMinHours: 5 };
    assert.equal(deriveDeviceStatus(karachi("10:30"), null, "Asia/Karachi", changed), "HALF_ONSITE");
    assert.equal(deriveDeviceStatus(karachi("09:00"), karachi("11:00"), "Asia/Karachi", changed), "HALF_ONSITE");
    assert.equal(deriveDeviceStatus(karachi("09:00"), karachi("09:30"), "Asia/Karachi", changed), "LEAVE");
  });
});
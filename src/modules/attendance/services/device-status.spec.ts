// Purpose: Cover the device cutoffs: check-in-only days, short spans, late arrivals, and early departures.
// Boundary: Pure rules on the Asia/Karachi wall clock. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveDeviceStatus, DeviceAttendanceRules } from "./device-status";

const rules: DeviceAttendanceRules = {
  leaveMaxHours: 2,
  lateArrivalAfter: "11:00",
  lateArrivalFullDayHours: 8,
  earlyLeaveUntil: "16:00",
  shortDayMaxHours: 6,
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

  it("marks a span of at most two hours as leave", () => {
    assert.equal(status("09:00", "11:00"), "LEAVE");
    assert.equal(status("12:00", "14:00"), "LEAVE");
    assert.equal(status("09:00", "11:00:01"), "HALF_ONSITE");
  });

  it("marks a late arrival as half on-site unless the span reaches eight hours", () => {
    assert.equal(status("11:00:01", "18:00"), "HALF_ONSITE");
    assert.equal(status("11:30", "19:29:59"), "HALF_ONSITE");
    assert.equal(status("11:30", "19:30"), "FULL_ONSITE");
  });

  it("marks an on-time arrival as half on-site only when leaving by 16:00 within six hours", () => {
    assert.equal(status("10:00", "16:00"), "HALF_ONSITE");
    assert.equal(status("11:00", "15:00"), "HALF_ONSITE");
    assert.equal(status("10:00:01", "16:00:01"), "FULL_ONSITE");
    assert.equal(status("09:59:59", "16:00"), "FULL_ONSITE");
    assert.equal(status("11:00", "17:00"), "FULL_ONSITE");
  });

  it("follows changed rule values", () => {
    const changed = { ...rules, lateArrivalAfter: "10:00", leaveMaxHours: 3 };
    assert.equal(deriveDeviceStatus(karachi("10:30"), null, "Asia/Karachi", changed), "HALF_ONSITE");
    assert.equal(deriveDeviceStatus(karachi("09:00"), karachi("12:00"), "Asia/Karachi", changed), "LEAVE");
  });
});

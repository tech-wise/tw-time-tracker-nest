// Purpose: Cover the calendar-date helpers, including month clamping and the company-zone date.
// Boundary: Pure functions. No clock, no database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDays,
  addMonths,
  daysBetween,
  eachDay,
  eachExpectedWorkingDay,
  fromDbDate,
  instantAtLocalTime,
  isHoliday,
  isNonWorkingDay,
  minutesInZone,
  monthRange,
  isRealDate,
  isWeekend,
  toDbDate,
  todayIn,
} from "./calendar";

describe("calendar", () => {
  it("accepts only real YYYY-MM-DD dates", () => {
    assert.equal(isRealDate("2026-12-15"), true);
    assert.equal(isRealDate("2028-02-29"), true);
    assert.equal(isRealDate("2026-02-29"), false);
    assert.equal(isRealDate("2026-13-01"), false);
    assert.equal(isRealDate("15-12-2026"), false);
    assert.equal(isRealDate("2026-12-15T00:00:00Z"), false);
  });

  it("adds days and months, clamping to the end of a shorter month", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-12-15", -30), "2026-11-15");
    assert.equal(addMonths("2026-12-15", -2), "2026-10-15");
    assert.equal(addMonths("2026-03-31", -1), "2026-02-28");
    assert.equal(addMonths("2026-01-31", -2), "2025-11-30");
  });

  it("counts and lists days with both ends included", () => {
    assert.equal(daysBetween("2026-12-01", "2026-12-15"), 14);
    assert.deepEqual(eachDay("2026-12-14", "2026-12-16"), ["2026-12-14", "2026-12-15", "2026-12-16"]);
  });

  it("knows weekends and round-trips database dates", () => {
    assert.equal(isWeekend("2026-12-12"), true);
    assert.equal(isWeekend("2026-12-13"), true);
    assert.equal(isWeekend("2026-12-15"), false);
    assert.equal(fromDbDate(toDbDate("2026-12-15")), "2026-12-15");
  });

  it("treats weekends and company holidays as non-working days", () => {
    const holidays = new Set(["2026-08-14"]);
    assert.equal(isHoliday("2026-08-14", holidays), true);
    assert.equal(isNonWorkingDay("2026-08-14", holidays), true);
    assert.equal(isNonWorkingDay("2026-08-15", holidays), true);
    assert.equal(isNonWorkingDay("2026-08-13", holidays), false);
    assert.deepEqual(eachExpectedWorkingDay("2026-08-13", "2026-08-16", holidays), ["2026-08-13"]);
  });

  it("reads today in the company time zone, which can differ from UTC", () => {
    const lateEveningUtc = new Date("2026-12-15T20:30:00.000Z");
    assert.equal(todayIn("UTC", lateEveningUtc), "2026-12-15");
    assert.equal(todayIn("Asia/Karachi", lateEveningUtc), "2026-12-16");
  });

  it("gives the first and last day of a month, including February in a leap year and December", () => {
    assert.deepEqual(monthRange(2026, 11), { first: "2026-11-01", last: "2026-11-30" });
    assert.deepEqual(monthRange(2026, 12), { first: "2026-12-01", last: "2026-12-31" });
    assert.deepEqual(monthRange(2028, 2), { first: "2028-02-01", last: "2028-02-29" });
  });

  it("builds a UTC instant for a local wall-clock time", () => {
    const karachi = instantAtLocalTime("2026-12-15", "09:00", "Asia/Karachi");
    assert.equal(karachi.toISOString(), "2026-12-15T04:00:00.000Z");
    assert.equal(minutesInZone(karachi, "Asia/Karachi"), 9 * 60);
    const utc = instantAtLocalTime("2026-12-15", "18:00", "UTC");
    assert.equal(utc.toISOString(), "2026-12-15T18:00:00.000Z");
  });
});

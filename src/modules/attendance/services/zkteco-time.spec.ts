// Purpose: Check machine time conversion and same-second duplicate detection.
// Boundary: No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { instantAtLocalDateTime, sameSecond } from "./zkteco-time";

describe("instantAtLocalDateTime", () => {
  it("reads a machine time as an Asia/Karachi instant", () => {
    assert.equal(instantAtLocalDateTime("2026-12-23", "09:05:12", "Asia/Karachi")?.toISOString(), "2026-12-23T04:05:12.000Z");
  });

  it("rejects an impossible date or time", () => {
    assert.equal(instantAtLocalDateTime("2026-02-30", "09:05:12", "Asia/Karachi"), null);
    assert.equal(instantAtLocalDateTime("2026-12-23", "24:00:00", "Asia/Karachi"), null);
  });
});

describe("sameSecond", () => {
  it("treats a stored ISO time and the machine time as the same punch", () => {
    assert.equal(sameSecond("2026-12-23T04:05:12.000Z", new Date("2026-12-23T04:05:12.400Z")), true);
    assert.equal(sameSecond("2026-12-23T04:05:12.000Z", new Date("2026-12-23T04:05:13.000Z")), false);
  });
});

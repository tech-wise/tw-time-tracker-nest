// Purpose: Cover the unmarked grace window (editable through the 2nd of the next month) and default list range.
// Boundary: Pure helpers. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultUnmarkedRange, isPastUnmarkedEditDeadline, unmarkedEditDeadline } from "./unmarked-lock";

describe("unmarkedEditDeadline", () => {
  it("locks December days after 2 January", () => {
    assert.equal(unmarkedEditDeadline("2026-12-01"), "2027-01-02");
    assert.equal(unmarkedEditDeadline("2026-12-31"), "2027-01-02");
    assert.equal(isPastUnmarkedEditDeadline("2026-12-15", "2027-01-02"), false);
    assert.equal(isPastUnmarkedEditDeadline("2026-12-15", "2027-01-03"), true);
  });

  it("locks November days after 2 December", () => {
    assert.equal(unmarkedEditDeadline("2026-11-10"), "2026-12-02");
    assert.equal(isPastUnmarkedEditDeadline("2026-11-10", "2026-12-02"), false);
    assert.equal(isPastUnmarkedEditDeadline("2026-11-10", "2026-12-03"), true);
  });
});

describe("defaultUnmarkedRange", () => {
  it("includes the previous month while still on or before the grace day", () => {
    assert.deepEqual(defaultUnmarkedRange("2027-01-01"), { from: "2026-12-01", to: "2027-01-01" });
    assert.deepEqual(defaultUnmarkedRange("2027-01-02"), { from: "2026-12-01", to: "2027-01-02" });
  });

  it("uses the current month once past the grace day", () => {
    assert.deepEqual(defaultUnmarkedRange("2027-01-03"), { from: "2027-01-01", to: "2027-01-03" });
    assert.deepEqual(defaultUnmarkedRange("2026-12-15"), { from: "2026-12-01", to: "2026-12-15" });
  });
});

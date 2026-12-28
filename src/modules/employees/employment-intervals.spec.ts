// Purpose: Cover employment spans built from status history.
// Boundary: Pure functions. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { employmentIntervals, isEmployedDuring, isEmployedOn, isEmployedThroughout } from "./employment-intervals";

describe("employmentIntervals", () => {
  it("starts on the joining date and stays open across active status changes", () => {
    const spans = employmentIntervals("2026-01-05", [
      { status: "PROBATION", effectiveDate: "2026-01-05" },
      { status: "PERMANENT", effectiveDate: "2026-04-01" },
    ]);
    assert.deepEqual(spans, [{ from: "2026-01-05", until: null }]);
    assert.equal(isEmployedOn(spans, "2026-01-05"), true);
  });

  it("ends on the first leaving change and ignores a later leaving status", () => {
    const spans = employmentIntervals("2026-01-05", [
      { status: "PERMANENT", effectiveDate: "2026-01-05" },
      { status: "RESIGNED", effectiveDate: "2026-11-10" },
      { status: "TERMINATED", effectiveDate: "2026-11-20" },
    ]);
    assert.deepEqual(spans, [{ from: "2026-01-05", until: "2026-11-10" }]);
    assert.equal(isEmployedOn(spans, "2026-11-09"), true);
    assert.equal(isEmployedOn(spans, "2026-11-10"), false);
  });

  it("starts a new span on a rehire", () => {
    const spans = employmentIntervals("2026-01-05", [
      { status: "PERMANENT", effectiveDate: "2026-01-05" },
      { status: "TERMINATED", effectiveDate: "2026-11-09" },
      { status: "CONTRACT", effectiveDate: "2026-11-16" },
    ]);
    assert.deepEqual(spans, [
      { from: "2026-01-05", until: "2026-11-09" },
      { from: "2026-11-16", until: null },
    ]);
    assert.equal(isEmployedOn(spans, "2026-11-12"), false);
    assert.equal(isEmployedDuring(spans, "2026-11-01", "2026-11-30"), true);
    assert.equal(isEmployedThroughout(spans, "2026-11-01", "2026-11-30"), false);
  });

  it("keeps one span when leaving and returning fall on the same day", () => {
    const spans = employmentIntervals("2026-01-05", [
      { status: "RESIGNED", effectiveDate: "2026-11-09" },
      { status: "PERMANENT", effectiveDate: "2026-11-09" },
    ]);
    assert.deepEqual(spans, [{ from: "2026-01-05", until: null }]);
  });
});

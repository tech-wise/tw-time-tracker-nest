// Purpose: Cover employee id generation from department code, joining date, and existing ids.
// Boundary: Pure function tests. No HTTP and no SQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextEmployeeCode } from "./employee-code";

describe("nextEmployeeCode", () => {
  it("starts a department at 001 using joining year and month", () => {
    assert.equal(nextEmployeeCode("TE", "2013-01-15", []), "TE1301001");
  });

  it("uses the next department sequence, not a per-month count", () => {
    const existing = ["TE1301001", "TE2101002", "TE0401003", "TE2501010"];
    assert.equal(nextEmployeeCode("TE", "2026-12-22", existing), "TE2612011");
  });

  it("ignores other department codes and ids that do not match the pattern", () => {
    const existing = ["TD2402008", "TE-OLD", "TE1301001"];
    assert.equal(nextEmployeeCode("te", "2026-01-01", existing), "TE2601002");
  });

  it("skips a candidate that is already taken", () => {
    const existing = ["TE1301001", "TE2612002"];
    assert.equal(nextEmployeeCode("TE", "2026-12-01", existing), "TE2612003");
  });
});

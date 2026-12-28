// Purpose: Cover the conversion between decimal money strings and whole cents.
// Boundary: Pure functions. No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMoney, parseMoney } from "./money";

describe("money", () => {
  it("reads whole numbers and one or two decimals as cents", () => {
    assert.equal(parseMoney("50000"), 5_000_000);
    assert.equal(parseMoney("50000.5"), 5_000_050);
    assert.equal(parseMoney("0.07"), 7);
    assert.equal(parseMoney("9999999999.99"), 999_999_999_999);
  });

  it("refuses text that is not an amount", () => {
    for (const text of ["", "-1", "1.234", "1,000", "abc", "1e5", ".5", "12345678901"]) {
      assert.equal(parseMoney(text), null, text);
    }
  });

  it("formats cents with two decimals", () => {
    assert.equal(formatMoney(5_000_050), "50000.50");
    assert.equal(formatMoney(7), "0.07");
    assert.equal(formatMoney(0), "0.00");
    assert.equal(formatMoney(-250), "-2.50");
    assert.equal(formatMoney(-50), "-0.50");
  });
});

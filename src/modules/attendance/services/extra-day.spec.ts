// Purpose: Cover Extra Day detection for weekend/holiday work marks.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isExtraDay, isExtraDayWorkStatus } from "./extra-day";

describe("extra-day", () => {
  const holidays = new Set(["2026-08-14"]);

  it("treats work statuses as Extra Day eligible", () => {
    assert.equal(isExtraDayWorkStatus("FULL_ONSITE"), true);
    assert.equal(isExtraDayWorkStatus("HALF_WFH"), true);
    assert.equal(isExtraDayWorkStatus("LEAVE"), false);
  });

  it("counts work on a weekend or holiday as an Extra Day", () => {
    assert.equal(isExtraDay("2026-08-15", "FULL_ONSITE", holidays), true); // Saturday
    assert.equal(isExtraDay("2026-08-14", "HALF_ONSITE", holidays), true); // holiday
    assert.equal(isExtraDay("2026-08-13", "FULL_ONSITE", holidays), false); // Thursday
    assert.equal(isExtraDay("2026-08-15", "LEAVE", holidays), false);
  });
});

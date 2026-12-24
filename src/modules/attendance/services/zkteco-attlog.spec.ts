// Purpose: Check ATTLOG parsing and same-second duplicate detection.
// Boundary: No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { instantAtLocalDateTime, parseAttlog, sameSecond } from "./zkteco-attlog";

describe("parseAttlog", () => {
  it("reads a tab-separated punch as an Asia/Karachi instant", () => {
    const lines = parseAttlog("1001\t2026-12-23 09:05:12\t0\t1\t0\n", "Asia/Karachi");
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.deviceUserId, "1001");
    assert.equal(lines[0]?.punchedAt.toISOString(), instantAtLocalDateTime("2026-12-23", "09:05:12", "Asia/Karachi")?.toISOString());
    assert.equal(lines[0]?.punchedAt.toISOString(), "2026-12-23T04:05:12.000Z");
  });

  it("skips blank and malformed lines", () => {
    assert.deepEqual(parseAttlog("\nnot a punch\n", "Asia/Karachi"), []);
  });
});

describe("sameSecond", () => {
  it("treats a stored ISO time and the machine time as the same punch", () => {
    assert.equal(sameSecond("2026-12-23T04:05:12.000Z", new Date("2026-12-23T04:05:12.400Z")), true);
    assert.equal(sameSecond("2026-12-23T04:05:12.000Z", new Date("2026-12-23T04:05:13.000Z")), false);
  });
});

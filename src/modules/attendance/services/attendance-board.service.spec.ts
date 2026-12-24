// Purpose: Cover the day board and the unmarked list.
// Boundary: An in-memory repository, a stub employees service, a fixed calendar, and empty holidays. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { record, service } from "./attendance-test-support";

describe("AttendanceService.onDate", () => {
  it("leaves out employees who have left", async () => {
    const { service: attendance } = service([record("e3", "2026-12-15", "FULL_ONSITE")]);
    const page = await attendance.onDate({ page: 1, pageSize: 20 });
    assert.deepEqual(page.items.map((item) => item.employee.id), ["e1", "e2"]);
    assert.equal(page.total, 2);
  });

  it("lists every employee on the page with the mark for the date or null", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "HALF_ONSITE")]);
    const page = await attendance.onDate({ page: 1, pageSize: 20 });
    assert.equal(page.date, "2026-12-15");
    assert.equal(page.total, 2);
    assert.equal(page.items[0]?.attendance?.label, "Half on-site");
    assert.equal(page.items[1]?.attendance, null);
    assert.equal((await attendance.onDate({ date: "2026-12-14", page: 1, pageSize: 20 })).items[0]?.attendance, null);
  });

  it("filters by statuses and returns only marked rows", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "FULL_WFH")]);
    const page = await attendance.onDate({ page: 1, pageSize: 20, statuses: ["FULL_WFH"] });
    assert.equal(page.total, 1);
    assert.equal(page.items[0]?.employee.id, "e1");
    assert.equal(page.items[0]?.attendance?.status, "FULL_WFH");
  });
});

describe("AttendanceService.listUnmarked", () => {
  it("lists weekdays with no attendance row for active employees", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "FULL_ONSITE")]);
    const page = await attendance.listUnmarked({ from: "2026-12-14", to: "2026-12-15", page: 1, pageSize: 20 });
    assert.equal(page.from, "2026-12-14");
    assert.equal(page.to, "2026-12-15");
    const e1 = page.items.find((row) => row.employee.id === "e1");
    assert.deepEqual(e1?.unmarkedDates, ["2026-12-14"]);
    assert.ok(page.items.every((row) => row.employee.id !== "e3"));
  });

  it("defaults to the current month, including the previous month during the grace window", async () => {
    const { service: attendance } = service();
    const page = await attendance.listUnmarked({ page: 1, pageSize: 20 });
    assert.equal(page.from, "2026-12-01");
    assert.equal(page.to, "2026-12-15");
  });

  it("filters employees by employee id and name, but not email", async () => {
    const { service: attendance } = service([record("e1", "2026-12-15", "FULL_ONSITE")]);
    const byCode = await attendance.listUnmarked({
      from: "2026-12-14",
      to: "2026-12-15",
      page: 1,
      pageSize: 20,
      search: "TEe1",
    });
    assert.deepEqual(
      byCode.items.map((row) => row.employee.id),
      ["e1"],
    );
    const byEmail = await attendance.listUnmarked({
      from: "2026-12-14",
      to: "2026-12-15",
      page: 1,
      pageSize: 20,
      search: "e1@tw.local",
    });
    assert.deepEqual(byEmail.items, []);
    const none = await attendance.listUnmarked({
      from: "2026-12-14",
      to: "2026-12-15",
      page: 1,
      pageSize: 20,
      search: "nobody-matches",
    });
    assert.deepEqual(none.items, []);
  });
});

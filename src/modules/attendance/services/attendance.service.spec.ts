// Purpose: Cover attendance labels, mark and unmark, bulk mark, employee history, leavers, and the edit lock.
// Boundary: An in-memory repository, a stub employees service, a fixed calendar, and fixed device cutoffs stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { ATTENDANCE_STATUSES } from "../types";
import { labelFor, statusOptions } from "./attendance-labels";
import { record, service } from "./attendance-test-support";

describe("attendance labels", () => {
  it("gives every status a label and lists them in declared order", () => {
    assert.deepEqual(statusOptions().map((option) => option.status), [...ATTENDANCE_STATUSES]);
    for (const status of ATTENDANCE_STATUSES) {
      assert.notEqual(labelFor(status), "");
    }
    assert.equal(labelFor("HALF_WFH"), "Half WFH");
    assert.equal(labelFor("HALF_ONSITE"), "Half on-site");
    assert.equal(labelFor("HALF_ONSITE_HALF_WFH"), "Half on-site / half WFH");
  });
});

describe("AttendanceService.mark and unmark", () => {
  it("marks a day with both times stored", async () => {
    const setup = service();
    const marked = await setup.service.mark({
      employeeId: "e1",
      date: "2026-12-14",
      status: "FULL_WFH",
      checkInTime: "09:00",
      checkOutTime: "18:00",
      markedById: "u1",
    });
    assert.equal(marked.label, "Full WFH");
    assert.equal(marked.markedBy?.name, "Hamza Raza");
    assert.equal(marked.checkInAt, "2026-12-14T09:00:00.000Z");
    assert.equal(marked.checkOutAt, "2026-12-14T18:00:00.000Z");
    assert.equal(setup.repository.lastUpsert?.checkInAt?.toISOString(), "2026-12-14T09:00:00.000Z");
  });

  it("refuses a non-leave mark without both times", async () => {
    const { service: attendance } = service();
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-12-14", status: "FULL_ONSITE", markedById: "u1" }),
      InvalidInputError,
    );
  });

  it("refuses a status that does not match the worked hours", async () => {
    const { service: attendance } = service();
    await assert.rejects(
      attendance.mark({
        employeeId: "e1",
        date: "2026-12-14",
        status: "FULL_ONSITE",
        checkInTime: "09:00",
        checkOutTime: "11:00",
        markedById: "u1",
      }),
      InvalidInputError,
    );
  });

  it("stores custom check-in/out times and clears times for leave when omitted", async () => {
    const setup = service();
    const custom = await setup.service.mark({
      employeeId: "e1",
      date: "2026-12-14",
      status: "HALF_ONSITE",
      checkInTime: "09:00",
      checkOutTime: "13:00",
      markedById: "u1",
    });
    assert.equal(custom.checkInAt, "2026-12-14T09:00:00.000Z");
    assert.equal(custom.checkOutAt, "2026-12-14T13:00:00.000Z");

    const leave = await setup.service.mark({ employeeId: "e1", date: "2026-12-15", status: "LEAVE", markedById: "u1" });
    assert.equal(leave.checkInAt, null);
    assert.equal(leave.checkOutAt, null);
  });

  it("refuses a single time or an out that is not after in", async () => {
    const { service: attendance } = service();
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-12-14", status: "FULL_ONSITE", checkInTime: "09:00", markedById: "u1" }),
      InvalidInputError,
    );
    await assert.rejects(
      attendance.mark({
        employeeId: "e1",
        date: "2026-12-14",
        status: "FULL_ONSITE",
        checkInTime: "18:00",
        checkOutTime: "09:00",
        markedById: "u1",
      }),
      InvalidInputError,
    );
  });

  it("refuses an unknown employee", async () => {
    await assert.rejects(service().service.mark({ employeeId: "nope", date: "2026-12-14", status: "LEAVE", markedById: "u1" }), NotFoundError);
    await assert.rejects(service().service.unmark("nope", "2026-12-14"), NotFoundError);
  });

  it("removes a mark and reports a day that had none", async () => {
    const { service: attendance } = service([record("e1", "2026-12-14", "FULL_ONSITE")]);
    await attendance.unmark("e1", "2026-12-14");
    await assert.rejects(attendance.unmark("e1", "2026-12-13"), NotFoundError);
  });
});

describe("AttendanceService.markMany", () => {
  it("marks several employees on one day and deduplicates ids", async () => {
    const { service: attendance } = service();
    const result = await attendance.markMany({
      date: "2026-12-14",
      employeeIds: ["e1", "e2", "e1"],
      status: "FULL_ONSITE",
      checkInTime: "09:00",
      checkOutTime: "18:00",
      markedById: "u1",
    });
    assert.equal(result.date, "2026-12-14");
    assert.deepEqual(
      result.items.map((row) => row.employeeId),
      ["e1", "e2"],
    );
    assert.equal(result.skipped.length, 0);
    assert.equal(result.items[0]?.status, "FULL_ONSITE");
  });

  it("skips leavers, CEO, and unknown ids while marking the rest", async () => {
    const { service: attendance } = service();
    const result = await attendance.markMany({
      date: "2026-12-14",
      employeeIds: ["e1", "e3", "ceo1", "missing"],
      status: "LEAVE",
      markedById: "u1",
    });
    assert.deepEqual(
      result.items.map((row) => row.employeeId),
      ["e1"],
    );
    assert.equal(result.skipped.length, 3);
    assert.ok(result.skipped.some((row) => row.employeeId === "e3"));
    assert.ok(result.skipped.some((row) => row.employeeId === "ceo1"));
    assert.ok(result.skipped.some((row) => row.employeeId === "missing"));
  });

  it("refuses an empty employee list", async () => {
    await assert.rejects(
      service().service.markMany({ date: "2026-12-14", employeeIds: [], status: "FULL_ONSITE", markedById: "u1" }),
      InvalidInputError,
    );
  });
});

describe("AttendanceService.forEmployee", () => {
  it("defaults to the 31 days ending today and counts every status", async () => {
    const rows = [
      record("e1", "2026-12-14", "FULL_ONSITE"),
      record("e1", "2026-12-15", "FULL_ONSITE"),
      record("e1", "2026-12-10", "LEAVE"),
      record("e1", "2026-10-01", "FULL_ONSITE"),
    ];
    const { service: attendance, repository } = service(rows);
    const result = await attendance.forEmployee("e1", false);
    assert.deepEqual(repository.ranges, [{ from: "2026-11-15", to: "2026-12-15" }]);
    assert.deepEqual(result.items.map((item) => item.date), ["2026-12-10", "2026-12-14", "2026-12-15"]);
    assert.equal(result.summary.FULL_ONSITE, 2);
    assert.equal(result.summary.LEAVE, 1);
    assert.equal(result.summary.HALF_ONSITE, 0);
    assert.equal(result.items[0]?.label, "Leave");
  });

  it("refuses a reversed range and a range over a year", async () => {
    const { service: attendance } = service();
    await assert.rejects(attendance.forEmployee("e1", false, "2026-12-15", "2026-12-01"), InvalidInputError);
    await assert.rejects(attendance.forEmployee("e1", false, "2025-12-01", "2026-12-15"), InvalidInputError);
    await attendance.forEmployee("e1", false, "2025-12-15", "2026-12-15");
  });
});

describe("employees who have left", () => {
  it("refuses marking and removing without attendance.read_former", async () => {
    const { service: attendance } = service([record("e3", "2026-12-01", "FULL_ONSITE")]);
    await assert.rejects(attendance.mark({ employeeId: "e3", date: "2026-12-02", status: "FULL_ONSITE", markedById: "u1" }), PermissionDeniedError);
    await assert.rejects(attendance.unmark("e3", "2026-12-01"), PermissionDeniedError);
  });

  it("lets a holder of attendance.read_former correct days the leaver was employed", async () => {
    const { service: attendance, repository } = service([record("e3", "2026-12-01", "FULL_ONSITE")]);
    const marked = await attendance.mark(
      { employeeId: "e3", date: "2026-12-09", status: "FULL_WFH", checkInTime: "09:00", checkOutTime: "18:00", markedById: "u1" },
      true,
    );
    assert.equal(marked.status, "FULL_WFH");
    assert.equal(repository.lastUpsert?.employeeId, "e3");
    await attendance.unmark("e3", "2026-12-01", true);
    assert.equal(await repository.findRecordId("e3", "2026-12-01"), null);
  });

  it("refuses corrections on or after the leaving day and after the edit deadline", async () => {
    const { service: attendance } = service([record("e3", "2026-12-10", "FULL_ONSITE"), record("e3", "2026-11-10", "FULL_ONSITE")]);
    await assert.rejects(attendance.mark({ employeeId: "e3", date: "2026-12-10", status: "LEAVE", markedById: "u1" }, true), ConflictError);
    await assert.rejects(attendance.unmark("e3", "2026-12-10", true), ConflictError);
    await assert.rejects(
      attendance.mark({ employeeId: "e3", date: "2026-11-10", status: "LEAVE", markedById: "u1" }, true),
      (error: unknown) => error instanceof ConflictError && /locked/.test(error.message),
    );
    await assert.rejects(attendance.unmark("e3", "2026-11-10", true), (error: unknown) => error instanceof ConflictError && /locked/.test(error.message));
  });

  it("shows their days only to a caller who may read former employees", async () => {
    const { service: attendance } = service([record("e3", "2026-12-01", "FULL_ONSITE")]);
    await assert.rejects(attendance.forEmployee("e3", false), PermissionDeniedError);
    const result = await attendance.forEmployee("e3", true);
    assert.equal(result.summary.FULL_ONSITE, 1);
  });
});

describe("AttendanceService mark lock after unmarked grace", () => {
  it("refuses manual mark and unmark after the 2nd of the following month", async () => {
    const { service: attendance } = service([record("e1", "2026-11-10", "FULL_ONSITE")]);
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-11-10", status: "LEAVE", markedById: "u1" }),
      ConflictError,
    );
    await assert.rejects(attendance.unmark("e1", "2026-11-10"), ConflictError);
  });

  it("refuses a future date on mark, unmark, and bulk mark", async () => {
    const { service: attendance } = service([record("e1", "2026-12-16", "FULL_ONSITE")]);
    await assert.rejects(
      attendance.mark({ employeeId: "e1", date: "2026-12-16", status: "LEAVE", markedById: "u1" }),
      InvalidInputError,
    );
    await assert.rejects(attendance.unmark("e1", "2026-12-16"), InvalidInputError);
    await assert.rejects(
      attendance.markMany({ date: "2026-12-16", employeeIds: ["e1"], status: "FULL_ONSITE", markedById: "u1" }),
      InvalidInputError,
    );
  });
});

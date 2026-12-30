// Purpose: Cover the ATTENDANCE_WITHOUT_TIMES exception for device punches and manual marks, on covered and uncovered dates.
// Boundary: An in-memory repository, a stub employees service, and a fixed calendar (today is 2026-12-15). No HTTP and no SQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError } from "../../../common/domain-errors";
import { AttendanceStatus } from "../types";
import { deviceConfig, employees, record, service, TimesException } from "./attendance-test-support";
import { ZktecoPunchService } from "./zkteco-punch.service";

const partOfMonth: TimesException[] = [{ employeeId: "e1", startsOn: "2026-12-08", endsOn: "2026-12-10" }];
const openEnded: TimesException[] = [{ employeeId: "e1", startsOn: "2026-12-08", endsOn: null }];
const punchOn = (date: string, time: string, employeeCode = "TEe1") => ({ employeeCode, punchedAt: new Date(`${date}T${time}:00.000Z`) });

describe("device punches with ATTENDANCE_WITHOUT_TIMES", () => {
  it("stores a full on-site day with no times and no session, whatever the scan time", async () => {
    for (const time of ["00:01", "09:00", "11:01", "17:30", "23:59"]) {
      const { service: attendance, repository } = service([], openEnded);
      const result = await attendance.punch(punchOn("2026-12-15", time));
      assert.equal(result.punch, "IN", time);
      const { status, source, checkInAt, checkOutAt } = result.attendance;
      assert.deepEqual({ status, source, checkInAt, checkOutAt }, { status: "FULL_ONSITE", source: "DEVICE", checkInAt: null, checkOutAt: null }, time);
      assert.deepEqual(repository.sessions, [], time);
    }
  });

  it("changes nothing on later scans that day", async () => {
    const { service: attendance, repository } = service([], openEnded);
    await attendance.punch(punchOn("2026-12-15", "09:00"));
    const stored = [...repository.rows];
    for (const time of ["09:00", "09:02", "10:30", "18:00", "08:00"]) {
      const repeat = await attendance.punch(punchOn("2026-12-15", time));
      assert.equal(repeat.punch, "IGNORED", time);
      assert.equal(repeat.attendance.checkInAt, null);
    }
    assert.deepEqual(repository.rows, stored);
    assert.deepEqual(repository.sessions, []);
  });

  it("keeps a manual mark, including leave", async () => {
    for (const status of ["LEAVE", "HALF_WFH"] as const) {
      const manual = record("e1", "2026-12-15", status);
      const { service: attendance, repository } = service([manual], openEnded);
      await assert.rejects(attendance.punch(punchOn("2026-12-15", "09:00")), ConflictError);
      assert.deepEqual(repository.rows, [manual]);
    }
  });

  it("does not rewrite a device day already stored with times", async () => {
    const timed = record("e1", "2026-12-15", "HALF_ONSITE", { source: "DEVICE", checkInAt: "2026-12-15T11:30:00.000Z" });
    const { service: attendance, repository } = service([timed], openEnded);
    assert.equal((await attendance.punch(punchOn("2026-12-15", "18:00"))).punch, "IGNORED");
    assert.deepEqual(repository.rows, [timed]);
    assert.deepEqual(repository.sessions, []);
  });

  it("applies only from the first to the last covered date", async () => {
    const { service: attendance, repository } = service([], partOfMonth);
    for (const [date, covered] of [
      ["2026-12-07", false],
      ["2026-12-08", true],
      ["2026-12-10", true],
      ["2026-12-11", false],
    ] as const) {
      const first = await attendance.punch(punchOn(date, "11:30"));
      assert.equal(first.attendance.status, covered ? "FULL_ONSITE" : "HALF_ONSITE", date);
      assert.equal(first.attendance.checkInAt, covered ? null : `${date}T11:30:00.000Z`, date);
      assert.equal((await attendance.punch(punchOn(date, "18:00"))).punch, covered ? "IGNORED" : "OUT", date);
    }
    assert.equal(repository.sessions.length, 2);
  });

  it("leaves other employees on the normal rules", async () => {
    const { service: attendance, repository } = service([], openEnded);
    const other = await attendance.punch(punchOn("2026-12-15", "11:30", "TEe2"));
    assert.equal(other.attendance.status, "HALF_ONSITE");
    assert.equal(other.attendance.checkInAt, "2026-12-15T11:30:00.000Z");
    assert.equal(repository.sessions.length, 1);
  });

  it("still refuses a future date, a locked date, and a leaver", async () => {
    const { service: attendance } = service([], [
      { employeeId: "e1", startsOn: "2026-01-01", endsOn: null },
      { employeeId: "e3", startsOn: "2026-01-01", endsOn: null },
    ]);
    await assert.rejects(attendance.punch(punchOn("2026-12-16", "09:00")), InvalidInputError);
    await assert.rejects(attendance.punch(punchOn("2026-11-30", "09:00")), ConflictError);
    await assert.rejects(attendance.punch(punchOn("2026-12-15", "09:00", "TEe3")), ConflictError);
  });

  it("tells the K50 bridge RECORDED for the first scan and IGNORED for the rest, including a retry", async () => {
    const { service: attendance } = service([], openEnded);
    const zkteco = new ZktecoPunchService(employees, attendance, { ...deviceConfig, zktecoSerials: ["K50"] });
    const outcomes: string[] = [];
    for (const time of ["09:00:00", "09:00:00", "18:00:00"]) {
      outcomes.push((await zkteco.receivePunch({ deviceSerial: "K50", deviceUserId: "1", punchedAt: `2026-12-15 ${time}` })).outcome);
    }
    assert.deepEqual(outcomes, ["RECORDED", "IGNORED", "IGNORED"]);
  });
});

describe("attendance with SALARY_OUTSIDE_SYSTEM", () => {
  const salaryOutside: TimesException = { type: "SALARY_OUTSIDE_SYSTEM", employeeId: "e1", startsOn: "2026-12-01", endsOn: null };

  it("follows the normal rules", async () => {
    const { service: attendance, repository } = service([], [salaryOutside]);
    const first = await attendance.punch(punchOn("2026-12-15", "09:00"));
    assert.equal(first.attendance.checkInAt, "2026-12-15T09:00:00.000Z");
    assert.equal((await attendance.punch(punchOn("2026-12-15", "18:00"))).punch, "OUT");
    assert.equal(repository.sessions.length, 1);
    const marked = await attendance.mark({
      employeeId: "e1",
      date: "2026-12-14",
      status: "FULL_ONSITE",
      checkInTime: "09:00",
      checkOutTime: "18:00",
      markedById: "u1",
    });
    assert.equal(marked.checkInAt, "2026-12-14T09:00:00.000Z");
  });

  it("leaves an ATTENDANCE_WITHOUT_TIMES exception on the same days in force", async () => {
    const { service: attendance } = service([], [salaryOutside, ...openEnded]);
    assert.equal((await attendance.punch(punchOn("2026-12-15", "09:00"))).attendance.checkInAt, null);
  });
});

describe("manual marks with ATTENDANCE_WITHOUT_TIMES", () => {
  const markOn = (date: string, status: AttendanceStatus, times: { checkInTime?: string; checkOutTime?: string } = {}) => ({
    employeeId: "e1",
    date,
    status,
    markedById: "u1",
    ...times,
  });

  it("keeps the chosen status and drops any times that were sent", async () => {
    const { service: attendance, repository } = service([], openEnded);
    repository.sessions.push({
      id: "s1",
      attendanceRecordId: "rec-e1-2026-12-15",
      checkInAt: "2026-12-15T09:00:00.000Z",
      checkOutAt: null,
    });
    repository.recordIds.set("e1:2026-12-15", "rec-e1-2026-12-15");
    for (const status of ["FULL_ONSITE", "HALF_ONSITE", "FULL_WFH", "HALF_WFH", "HALF_ONSITE_HALF_WFH"] as const) {
      for (const times of [{}, { checkInTime: "10:00", checkOutTime: "17:00" }, { checkInTime: "10:00" }]) {
        const marked = await attendance.mark(markOn("2026-12-15", status, times));
        assert.deepEqual([marked.status, marked.checkInAt, marked.checkOutAt], [status, null, null]);
      }
    }
    assert.equal(repository.sessions.length, 0);
  });

  it("handles leave with optional times only outside the exception", async () => {
    const plain = await service([], []).service.mark(markOn("2026-12-15", "LEAVE"));
    assert.deepEqual([plain.checkInAt, plain.checkOutAt], [null, null]);
    const timed = await service([], []).service.mark(markOn("2026-12-15", "LEAVE", { checkInTime: "09:00", checkOutTime: "10:00" }));
    assert.deepEqual([timed.checkInAt, timed.checkOutAt], ["2026-12-15T09:00:00.000Z", "2026-12-15T10:00:00.000Z"]);

    const exceptionLeave = await service([], openEnded).service.mark(markOn("2026-12-15", "LEAVE"));
    assert.deepEqual([exceptionLeave.checkInAt, exceptionLeave.checkOutAt], [null, null]);
    const exceptionLeaveTimed = await service([], openEnded).service.mark(
      markOn("2026-12-15", "LEAVE", { checkInTime: "09:00", checkOutTime: "10:00" }),
    );
    assert.deepEqual([exceptionLeaveTimed.checkInAt, exceptionLeaveTimed.checkOutAt], [null, null]);
  });

  it("stores times again on dates outside the exception", async () => {
    const { service: attendance } = service([], partOfMonth);
    assert.equal((await attendance.mark(markOn("2026-12-10", "FULL_ONSITE"))).checkInAt, null);
    for (const date of ["2026-12-07", "2026-12-11"]) {
      const marked = await attendance.mark(markOn(date, "FULL_ONSITE", { checkInTime: "09:00", checkOutTime: "18:00" }));
      assert.deepEqual([marked.checkInAt, marked.checkOutAt], [`${date}T09:00:00.000Z`, `${date}T18:00:00.000Z`]);
    }
  });

  it("drops times only for the covered employee in a bulk mark", async () => {
    const { service: attendance } = service([], openEnded);
    const result = await attendance.markMany({
      employeeIds: ["e1", "e2"],
      date: "2026-12-15",
      status: "FULL_ONSITE",
      checkInTime: "10:00",
      checkOutTime: "17:00",
      markedById: "u1",
    });
    assert.deepEqual(
      result.items.map((item) => [item.employeeId, item.checkInAt]),
      [
        ["e1", null],
        ["e2", "2026-12-15T10:00:00.000Z"],
      ],
    );
  });
});

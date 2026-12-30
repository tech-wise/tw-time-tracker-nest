// Purpose: Cover device punches: sessions, check-in, check-out, short-day leave, and refused identities.
// Boundary: An in-memory repository, a stub employees service, a fixed calendar, and fixed device cutoffs. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, PermissionDeniedError } from "../../../common/domain-errors";
import { FakeAttendanceRepository, record, service } from "./attendance-test-support";

const at = (time: string) => `2026-12-15T${time}:00.000Z`;
const punchAt = (time: string) => ({ employeeCode: "TEe1", punchedAt: new Date(at(time)) });
const sessionsOf = (repository: FakeAttendanceRepository) => repository.sessions.map((session) => [session.checkInAt, session.checkOutAt]);

describe("AttendanceService.punch", () => {
  it("records check-in by employee code and check-out by email", async () => {
    const { service: attendance } = service();
    const inn = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    assert.equal(inn.punch, "IN");
    assert.equal(inn.attendance.status, "FULL_ONSITE");
    assert.equal(inn.attendance.source, "DEVICE");
    const out = await attendance.punch({ email: "e1@tw.local", punchedAt: new Date("2026-12-15T18:00:00.000Z") });
    assert.equal(out.punch, "OUT");
    assert.equal(out.attendance.status, "FULL_ONSITE");
    assert.ok(out.attendance.checkOutAt);
  });

  it("marks a short day as leave", async () => {
    const { service: attendance } = service();
    await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    const out = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T10:30:00.000Z") });
    assert.equal(out.attendance.status, "LEAVE");
  });

  it("classifies a completed day by arrival, departure, and span", async () => {
    for (const [start, end, status] of [
      ["09:00", "11:00", "LEAVE"],
      ["10:00", "15:59", "HALF_ONSITE"],
      ["09:00", "15:01", "FULL_ONSITE"],
      ["11:00", "17:00", "FULL_ONSITE"],
      ["11:01", "16:59", "HALF_ONSITE"],
      ["11:01", "19:01", "FULL_ONSITE"],
    ] as const) {
      const { service: attendance } = service();
      await attendance.punch(punchAt(start));
      assert.equal((await attendance.punch(punchAt(end))).attendance.status, status, `${start}-${end}`);
    }
  });

  it("classifies a check-in-only day by the 11:00 cutoff", async () => {
    assert.equal((await service().service.punch(punchAt("11:00"))).attendance.status, "FULL_ONSITE");
    assert.equal((await service().service.punch(punchAt("11:01"))).attendance.status, "HALF_ONSITE");
  });

  it("keeps the stored status while a later session is open", async () => {
    const stored = record("e1", "2026-12-15", "HALF_ONSITE", { source: "DEVICE", checkInAt: at("09:00"), checkOutAt: at("16:00") });
    const { service: attendance } = service([stored]);
    const again = await attendance.punch(punchAt("16:30"));
    assert.equal(again.attendance.status, "HALF_ONSITE");
    assert.equal(again.attendance.checkOutAt, at("16:00"));
    assert.equal((await attendance.punch(punchAt("17:00"))).attendance.status, "FULL_ONSITE");
  });

  it("opens a session on the first punch and closes it on the next", async () => {
    const { service: attendance, repository } = service();
    const inn = await attendance.punch(punchAt("09:00"));
    assert.equal(inn.punch, "IN");
    assert.deepEqual(sessionsOf(repository), [[at("09:00"), null]]);
    assert.equal(inn.attendance.checkInAt, at("09:00"));
    assert.equal(inn.attendance.checkOutAt, null);

    const out = await attendance.punch(punchAt("13:00"));
    assert.equal(out.punch, "OUT");
    assert.deepEqual(sessionsOf(repository), [[at("09:00"), at("13:00")]]);
    assert.equal(out.attendance.checkInAt, at("09:00"));
    assert.equal(out.attendance.checkOutAt, at("13:00"));
    assert.equal(out.attendance.status, "HALF_ONSITE");
  });

  it("opens a second session and moves check-out to the latest closed session", async () => {
    const { service: attendance, repository } = service();
    await attendance.punch(punchAt("09:00"));
    await attendance.punch(punchAt("13:00"));

    const again = await attendance.punch(punchAt("14:00"));
    assert.equal(again.punch, "IN");
    assert.deepEqual(sessionsOf(repository), [[at("09:00"), at("13:00")], [at("14:00"), null]]);
    assert.equal(again.attendance.checkInAt, at("09:00"));
    assert.equal(again.attendance.checkOutAt, at("13:00"));
    assert.equal(again.attendance.status, "HALF_ONSITE");

    const last = await attendance.punch(punchAt("18:00"));
    assert.equal(last.punch, "OUT");
    assert.deepEqual(sessionsOf(repository), [[at("09:00"), at("13:00")], [at("14:00"), at("18:00")]]);
    assert.equal(last.attendance.checkInAt, at("09:00"));
    assert.equal(last.attendance.checkOutAt, at("18:00"));
    assert.equal(last.attendance.status, "FULL_ONSITE");
    assert.equal(repository.rows.length, 1);
    assert.deepEqual(await attendance.listSessions("e1", "2026-12-15", false), repository.sessions);
  });

  it("ignores a repeat scan within 5 minutes of check-out or of a later check-in", async () => {
    const { service: attendance, repository } = service();
    await attendance.punch(punchAt("09:00"));
    await attendance.punch(punchAt("13:00"));
    for (const time of ["13:00", "13:04", "11:00"]) {
      const repeat = await attendance.punch(punchAt(time));
      assert.equal(repeat.punch, "IGNORED");
      assert.equal(repeat.attendance.checkOutAt, at("13:00"));
    }
    assert.equal(repository.sessions.length, 1);

    assert.equal((await attendance.punch(punchAt("13:05"))).punch, "IN");
    assert.equal((await attendance.punch(punchAt("13:09"))).punch, "IGNORED");
    assert.deepEqual(sessionsOf(repository), [[at("09:00"), at("13:00")], [at("13:05"), null]]);
  });

  it("keeps a device day stored without sessions as its first session", async () => {
    const legacy = record("e1", "2026-12-15", "HALF_ONSITE", { source: "DEVICE", checkInAt: at("09:00"), checkOutAt: at("13:00") });
    const { service: attendance, repository } = service([legacy]);
    const again = await attendance.punch(punchAt("14:00"));
    assert.equal(again.punch, "IN");
    assert.deepEqual(sessionsOf(repository), [[at("09:00"), at("13:00")], [at("14:00"), null]]);
    assert.equal(again.attendance.checkInAt, at("09:00"));
  });

  it("keeps session history when the day is edited manually", async () => {
    const { service: attendance, repository } = service();
    await attendance.punch(punchAt("09:00"));
    await attendance.punch(punchAt("13:00"));
    const before = sessionsOf(repository);
    const manual = await attendance.mark({
      employeeId: "e1",
      date: "2026-12-15",
      status: "FULL_ONSITE",
      checkInTime: "09:00",
      checkOutTime: "18:00",
      markedById: "u1",
    });
    assert.equal(manual.source, "MANUAL");
    repository.rows = [record("e1", "2026-12-15", manual.status, { checkInAt: manual.checkInAt, checkOutAt: manual.checkOutAt })];
    await assert.rejects(attendance.punch(punchAt("18:00")), ConflictError);
    assert.deepEqual(sessionsOf(repository), before);
    assert.equal((await attendance.listSessions("e1", "2026-12-15", false)).length, 1);
  });

  it("guards a leaver's sessions behind attendance.read_former", async () => {
    const { service: attendance } = service();
    await assert.rejects(attendance.listSessions("e3", "2026-12-01", false), PermissionDeniedError);
    assert.deepEqual(await attendance.listSessions("e3", "2026-12-01", true), []);
  });

  it("ignores a repeat scan soon after check-in and keeps the day open", async () => {
    const { service: attendance, repository } = service();
    await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    for (const instant of ["2026-12-15T09:00:05.000Z", "2026-12-15T09:04:59.000Z", "2026-12-15T08:59:00.000Z"]) {
      const repeat = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date(instant) });
      assert.equal(repeat.punch, "IGNORED");
      assert.equal(repeat.attendance.status, "FULL_ONSITE");
      assert.equal(repeat.attendance.checkInAt, "2026-12-15T09:00:00.000Z");
      assert.equal(repeat.attendance.checkOutAt, null);
      assert.deepEqual(sessionsOf(repository), [[at("09:00"), null]]);
    }
    const out = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T18:00:00.000Z") });
    assert.equal(out.punch, "OUT");
    assert.equal(out.attendance.status, "FULL_ONSITE");
  });

  it("treats a scan at the end of the repeat window as check-out", async () => {
    const { service: attendance } = service();
    await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    const out = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:05:00.000Z") });
    assert.equal(out.punch, "OUT");
    assert.equal(out.attendance.status, "LEAVE");
  });

  it("does not overwrite a manual attendance mark", async () => {
    for (const manual of [
      record("e1", "2026-12-15", "LEAVE"),
      record("e1", "2026-12-15", "HALF_ONSITE", { checkInAt: "2026-12-15T09:00:00.000Z" }),
    ]) {
      const { service: attendance, repository } = service([manual]);
      await assert.rejects(attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T18:00:00.000Z") }), ConflictError);
      assert.deepEqual(repository.rows, [manual]);
      assert.deepEqual(repository.sessions, []);
    }
  });

  it("refuses a future date and a day past the attendance edit deadline", async () => {
    const { service: attendance, repository } = service();
    await assert.rejects(attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-16T09:00:00.000Z") }), InvalidInputError);
    await assert.rejects(attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-11-30T09:00:00.000Z") }), ConflictError);
    assert.deepEqual(repository.rows, []);
    const earlier = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-14T09:00:00.000Z") });
    assert.equal(earlier.punch, "IN");
  });

  it("refuses a leaver and a punch with no identity", async () => {
    const { service: attendance } = service();
    await assert.rejects(attendance.punch({ employeeCode: "TEe3", punchedAt: new Date("2026-12-15T09:00:00.000Z") }), ConflictError);
    await assert.rejects(attendance.punch({ punchedAt: new Date("2026-12-15T09:00:00.000Z") }), InvalidInputError);
  });
});

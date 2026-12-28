// Purpose: Cover device punches: check-in, check-out, short-day leave, and refused identities.
// Boundary: An in-memory repository, a stub employees service, a fixed calendar, and fixed device cutoffs. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError } from "../../../common/domain-errors";
import { record, service } from "./attendance-test-support";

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

  it("marks a short day as leave and refuses a third punch", async () => {
    const { service: attendance } = service();
    await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    const out = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T10:30:00.000Z") });
    assert.equal(out.attendance.status, "LEAVE");
    await assert.rejects(attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T18:00:00.000Z") }), ConflictError);
  });

  it("ignores a repeat scan soon after check-in and keeps the day open", async () => {
    const { service: attendance } = service();
    await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date("2026-12-15T09:00:00.000Z") });
    for (const at of ["2026-12-15T09:00:05.000Z", "2026-12-15T09:04:59.000Z", "2026-12-15T08:59:00.000Z"]) {
      const repeat = await attendance.punch({ employeeCode: "TEe1", punchedAt: new Date(at) });
      assert.equal(repeat.punch, "IGNORED");
      assert.equal(repeat.attendance.status, "FULL_ONSITE");
      assert.equal(repeat.attendance.checkInAt, "2026-12-15T09:00:00.000Z");
      assert.equal(repeat.attendance.checkOutAt, null);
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

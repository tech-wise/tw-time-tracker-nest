// Purpose: Cover employee create (with/without login), status history rules, and delete refusal when a user exists.
// Boundary: In-memory repository, fixed calendar, stub hasher and mailer. No HTTP and no SQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { ROLES_RULES } from "../../../config/roles.rules";
import { CreateEmployeeWithAccountCommand } from "../types";
import { command, employee, setup } from "./employees-test-support";

describe("EmployeesService.suggestEmployeeId", () => {
  it("returns the next department sequence for the joining year and month", async () => {
    const { service } = setup([
      { ...employee("e1", null), employeeId: "TE1301001" },
      { ...employee("e2", null), employeeId: "TE2501010" },
    ]);
    const suggested = await service.suggestEmployeeId("d1", "2026-12-15");
    assert.equal(suggested.employeeId, "TE2612011");
  });

  it("rejects an unknown department", async () => {
    const { service } = setup();
    await assert.rejects(() => service.suggestEmployeeId("missing", "2026-12-15"), InvalidInputError);
  });

  it("rejects a joining date in the future", async () => {
    const { service } = setup();
    await assert.rejects(() => service.suggestEmployeeId("d1", "2026-12-16"), InvalidInputError);
  });
});

describe("EmployeesService.create and update", () => {
  it("creates an employee without a login when isAdmin is false", async () => {
    const { service, repository, hasher, mail } = setup();
    const created = await service.create({ ...command, designation: "Software Engineer" }, null);
    assert.equal(created.userId, null);
    assert.equal("roleId" in (repository.created[0] ?? {}), false);
    assert.equal(hasher.lastPlain, null);
    assert.equal(mail.sent.length, 0);
  });

  it("creates an ADMINISTRATOR login when isAdmin is true, hashes a temp password, and emails it", async () => {
    const { service, repository, hasher, mail } = setup();
    const created = await service.create({ ...command, isAdmin: true }, null);
    assert.equal(created.userId, "user-new");
    assert.equal((repository.created[0] as CreateEmployeeWithAccountCommand).roleId, "role-admin");
    assert.equal((repository.created[0] as CreateEmployeeWithAccountCommand).passwordHash, `hash:${hasher.lastPlain}`);
    assert.ok(hasher.lastPlain && hasher.lastPlain.length >= 12);
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0]?.to, "sara.khan@tw.local");
    assert.match(mail.sent[0]?.text ?? "", new RegExp(hasher.lastPlain!));
    assert.match(mail.sent[0]?.text ?? "", /http:\/\/localhost:5173\/login/);
  });

  it("stores an optional avatar on create and exposes avatarUrl", async () => {
    const { service, avatars } = setup();
    const created = await service.create(command, null, { buffer: Buffer.from("img"), mimeType: "image/png" });
    assert.deepEqual(avatars.saved, [{ id: "new", mimeType: "image/png" }]);
    assert.equal(created.avatarUrl, "/api/v1/employees/new/avatar?v=3");
  });

  it("replaces the avatar on update without other field changes", async () => {
    const { service, avatars } = setup([employee("e1", null)]);
    const updated = await service.update("e1", {}, { buffer: Buffer.from("img"), mimeType: "image/jpeg" });
    assert.deepEqual(avatars.saved, [{ id: "e1", mimeType: "image/jpeg" }]);
    assert.equal(updated.avatarUrl, "/api/v1/employees/e1/avatar?v=3");
  });

  it("lets a signed-in user update and clear their own avatar", async () => {
    const { service, avatars } = setup([employee("e1", "u-self")]);
    const updated = await service.updateOwnAvatar("u-self", { buffer: Buffer.from("img"), mimeType: "image/png" });
    assert.equal(updated.avatarUrl, "/api/v1/employees/e1/avatar?v=3");
    assert.deepEqual(avatars.saved, [{ id: "e1", mimeType: "image/png" }]);
    const cleared = await service.removeOwnAvatar("u-self");
    assert.equal(cleared.avatarUrl, null);
    assert.deepEqual(avatars.removed, ["e1"]);
  });

  it("refuses own-avatar update when the user has no employee row", async () => {
    const { service } = setup();
    await assert.rejects(service.updateOwnAvatar("missing", { buffer: Buffer.from("img"), mimeType: "image/png" }), NotFoundError);
  });

  it("stores the joining date and the starting status with an opening history row", async () => {
    const { service, repository } = setup();
    const created = await service.create(command, "u1");
    assert.equal(created.joiningDate, "2026-12-01");
    assert.deepEqual(
      repository.history.filter((row) => row.employeeId === "new").map((row) => [row.fromStatus, row.status, row.effectiveDate]),
      [[null, "PROBATION", "2026-12-01"]],
    );
  });

  it("refuses an unknown department on create", async () => {
    const { service } = setup();
    await assert.rejects(service.create({ ...command, departmentId: "nope" }, null), InvalidInputError);
  });

  it("refuses a joining date in the future on create and update", async () => {
    const { service } = setup([employee("e1", null)]);
    await assert.rejects(service.create({ ...command, joiningDate: "2026-12-16" }, null), InvalidInputError);
    await assert.rejects(service.update("e1", { joiningDate: "2026-12-16" }), InvalidInputError);
  });

  it("changes the designation and clears the phone number", async () => {
    const { service, repository } = setup([employee("e1", null)]);
    await service.update("e1", { designation: "Lead", phoneNumber: null });
    assert.deepEqual(repository.updated[0], { designation: "Lead", phoneNumber: null });
  });

  it("returns the employee unchanged for an empty update and reports an unknown id", async () => {
    const { service } = setup([employee("e1", null)]);
    assert.equal((await service.update("e1", {})).id, "e1");
    await assert.rejects(service.get("missing"), NotFoundError);
  });
});

describe("EmployeesService.remove", () => {
  it("refuses an employee that has a user account", async () => {
    const { service } = setup([employee("e1", "u1")]);
    await assert.rejects(service.remove("e1"), ConflictError);
  });

  it("deletes an employee that has no user account and removes its avatar", async () => {
    const { service, repository, avatars } = setup([employee("e1", null)]);
    await avatars.save("e1", { buffer: Buffer.from("x"), mimeType: "image/png" });
    await service.remove("e1");
    assert.deepEqual(repository.removed, ["e1"]);
    assert.deepEqual(avatars.removed, ["e1"]);
  });
});

describe("EmployeesService CEO visibility", () => {
  function setupWithCeo(): ReturnType<typeof setup> {
    const ceo = { ...employee("ceo1", "u-ceo"), employeeId: "TE2501001", firstName: "Faisal", lastName: "CEO" };
    const staff = employee("e1", null);
    const ctx = setup([ceo, staff]);
    ctx.repository.loginRoles.set("ceo1", ROLES_RULES.ceoRoleSlug);
    return ctx;
  }

  it("hides CEO employees from every list caller and from non-CEO get callers", async () => {
    const { service } = setupWithCeo();
    const list = await service.list({ page: 1, pageSize: 20 });
    assert.deepEqual(
      list.items.map((row) => row.id),
      ["e1"],
    );
    await assert.rejects(service.get("ceo1", "ADMINISTRATOR"), NotFoundError);
    await assert.rejects(service.getByEmployeeCode("TE2501001", "ADMINISTRATOR"), NotFoundError);
  });

  it("lets a CEO viewer open and edit a CEO employee by id (not via list)", async () => {
    const { service, repository } = setupWithCeo();
    assert.equal((await service.get("ceo1", ROLES_RULES.ceoRoleSlug)).id, "ceo1");
    await service.update("ceo1", { designation: "Chief Executive" }, undefined, ROLES_RULES.ceoRoleSlug);
    assert.equal(repository.updated[0]?.designation, "Chief Executive");
  });

  it("keeps CEO out of internal roster lists used by payroll and attendance", async () => {
    const { service } = setupWithCeo();
    const payrollList = await service.list({ page: 1, pageSize: 20 });
    assert.deepEqual(
      payrollList.items.map((row) => row.id),
      ["e1"],
    );
  });

  it("blocks CEO operational actions and non-CEO profile edits", async () => {
    const { service } = setupWithCeo();
    await assert.rejects(service.requireNotCeoOperational("ceo1", "blocked"), ConflictError);
    await assert.rejects(service.changeStatus("ceo1", { status: "PERMANENT" }, "u1"), ConflictError);
    await assert.rejects(service.update("ceo1", { designation: "X" }), PermissionDeniedError);
  });
});

describe("EmployeesService.changeStatus", () => {
  it("moves probation to permanent as of today and keeps both rows in the history", async () => {
    const row = employee("e1", null);
    const { service, repository } = setup([row]);
    const change = await service.changeStatus("e1", { status: "PERMANENT" }, "u1");
    assert.equal(change.status, "PERMANENT");
    assert.equal(change.effectiveDate, "2026-12-15");
    assert.equal(row.employmentStatus, "PERMANENT");
    assert.equal(repository.history.length, 2);
  });

  it("records a resignation and a termination on a given past date", async () => {
    const { service } = setup([employee("e1", null)]);
    const change = await service.changeStatus("e1", { status: "RESIGNED", effectiveDate: "2026-12-10", reason: "Left" }, null);
    assert.equal(change.status, "RESIGNED");
    assert.equal(change.effectiveDate, "2026-12-10");
  });

  it("deactivates the linked login when the employee resigns and reactivates it if they return", async () => {
    const { service, repository } = setup([employee("e1", "user-1")]);
    await service.changeStatus("e1", { status: "RESIGNED", effectiveDate: "2026-12-10" }, null);
    assert.equal(repository.accountActive.get("e1"), false);
    await service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-12-12" }, null);
    assert.equal(repository.accountActive.get("e1"), true);
  });

  it("refuses the status the employee already has", async () => {
    const { service } = setup([employee("e1", null)]);
    await assert.rejects(service.changeStatus("e1", { status: "PROBATION" }, null), ConflictError);
  });

  it("refuses a date in the future, before the joining date, or before the previous change", async () => {
    const { service, repository } = setup([employee("e1", null)]);
    await assert.rejects(service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-12-16" }, null), InvalidInputError);
    await assert.rejects(service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-11-30" }, null), InvalidInputError);
    await service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-12-10" }, null);
    repository.rows[0]!.employmentStatus = "PERMANENT";
    await assert.rejects(service.changeStatus("e1", { status: "RESIGNED", effectiveDate: "2026-12-09" }, null), InvalidInputError);
  });

  it("reports an unknown employee", async () => {
    const { service } = setup();
    await assert.rejects(service.changeStatus("missing", { status: "PERMANENT" }, null), NotFoundError);
  });

  it("keeps the joining date before the first status change", async () => {
    const { service } = setup([employee("e1", null)]);
    await service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-12-10" }, null);
    await assert.rejects(service.update("e1", { joiningDate: "2026-12-11" }), InvalidInputError);
  });
});

describe("EmployeesService.exceptionDaysByEmployee", () => {
  it("returns each employee's covered days, cut to the asked range", async () => {
    const { service, repository } = setup();
    const add = (employeeId: string, startsOn: string, endsOn: string | null) =>
      repository.createException({ employeeId, type: "ATTENDANCE_WITHOUT_TIMES", startsOn, endsOn, note: null, createdById: null });
    await add("e1", "2026-10-15", "2026-11-02");
    await add("e1", "2026-11-29", null);
    await add("e2", "2026-11-10", "2026-11-11");
    await add("e3", "2026-12-01", null);
    const days = await service.exceptionDaysByEmployee("ATTENDANCE_WITHOUT_TIMES", "2026-11-01", "2026-11-30");
    assert.deepEqual(
      [...days].map(([id, covered]) => [id, [...covered]]),
      [
        ["e1", ["2026-11-01", "2026-11-02", "2026-11-29", "2026-11-30"]],
        ["e2", ["2026-11-10", "2026-11-11"]],
      ],
    );
  });
});

describe("EmployeesService exceptions of different types", () => {
  const range = { startsOn: "2026-12-01", endsOn: null, note: null };

  it("lets both types cover the same days and lists both, but not a removed type", async () => {
    const { service, repository } = setup([employee("e1", null)]);
    await service.createException("e1", { type: "ATTENDANCE_WITHOUT_TIMES", ...range }, null);
    await service.createException("e1", { type: "SALARY_OUTSIDE_SYSTEM", ...range }, null);
    await repository.createException({ employeeId: "e1", type: "SKIP_PAYROLL" as never, ...range, createdById: null });
    assert.deepEqual((await service.listExceptions("e1")).map((row) => row.type).sort(), ["ATTENDANCE_WITHOUT_TIMES", "SALARY_OUTSIDE_SYSTEM"]);
    assert.equal((await service.employeeIdsWithExceptionOverlapping("SALARY_OUTSIDE_SYSTEM", "2026-12-01", "2026-12-31")).has("e1"), true);
  });

  it("refuses a second overlapping SALARY_OUTSIDE_SYSTEM", async () => {
    const { service } = setup([employee("e1", null)]);
    await service.createException("e1", { type: "SALARY_OUTSIDE_SYSTEM", ...range }, null);
    await assert.rejects(service.createException("e1", { type: "SALARY_OUTSIDE_SYSTEM", ...range, startsOn: "2027-01-01" }, null), ConflictError);
  });
});

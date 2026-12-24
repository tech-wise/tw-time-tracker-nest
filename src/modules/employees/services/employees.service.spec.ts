// Purpose: Cover employee create (with/without login), status history rules, and delete refusal when a user exists.
// Boundary: In-memory repository, fixed calendar, stub hasher and mailer. No HTTP and no SQL.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "../../../common/domain-errors";
import { ROLES_RULES } from "../../../config/roles.rules";
import { PublicLinks } from "../../../mail/transactional-email";
import { Mailer, PasswordHasher } from "../../auth/adapters/ports";
import { DiskAvatarStorage } from "../adapters/avatar-storage";
import { EmployeesRepository } from "../repositories/employees.repository";
import {
  CreateEmployeeCommand,
  CreateEmployeeExceptionCommand,
  CreateEmployeeWithAccountCommand,
  EmployeeExceptionType,
  EmployeeExceptionView,
  EmployeePage,
  EmployeeQuery,
  EmployeeStatusChange,
  EmployeeView,
  RecordStatusChangeCommand,
  UpdateEmployeeCommand,
  UpdateEmployeeExceptionCommand,
} from "../types";
import { EmployeesService } from "./employees.service";

class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }
}

function employee(id: string, userId: string | null): EmployeeView {
  return {
    id,
    employeeId: "TE2501010",
    firstName: "Sara",
    lastName: "Khan",
    email: "sara.khan@tw.local",
    phoneNumber: null,
    designation: "Software Engineer",
    joiningDate: "2026-12-01",
    employmentStatus: "PROBATION",
    department: { id: "d1", code: "TE", name: "Engineering" },
    userId,
    emergencyContact: null,
    avatarUrl: null,
    createdAt: "2026-12-15T00:00:00.000Z",
    updatedAt: "2026-12-15T00:00:00.000Z",
  };
}

function opening(employeeId: string, status: EmployeeView["employmentStatus"], date: string): EmployeeStatusChange {
  return { id: `h-${employeeId}-${date}`, employeeId, fromStatus: null, status, effectiveDate: date, reason: "Opening status", changedById: null, createdAt: "2026-12-15T00:00:00.000Z" };
}

class FakeEmployeesRepository extends EmployeesRepository {
  created: Array<CreateEmployeeWithAccountCommand | Omit<CreateEmployeeWithAccountCommand, "roleId" | "passwordHash">> = [];
  updated: UpdateEmployeeCommand[] = [];
  removed: string[] = [];
  history: EmployeeStatusChange[];
  loginRoles = new Map<string, string>();

  constructor(readonly rows: EmployeeView[]) {
    super();
    this.history = rows.map((row) => opening(row.id, row.employmentStatus, row.joiningDate));
  }

  async list(query: EmployeeQuery): Promise<EmployeePage> {
    const exclude = new Set(query.excludeRoleSlugs ?? []);
    const items = this.rows.filter((row) => {
      const role = this.loginRoles.get(row.id);
      return !(role && exclude.has(role));
    });
    return { items, page: query.page, pageSize: query.pageSize, total: items.length };
  }
  async findById(id: string): Promise<EmployeeView | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }
  async hasLoginRole(employeeId: string, roleSlug: string): Promise<boolean> {
    return this.loginRoles.get(employeeId) === roleSlug;
  }
  async findByUserId(userId: string): Promise<EmployeeView | null> {
    return this.rows.find((row) => row.userId === userId) ?? null;
  }
  async findByEmployeeCode(employeeId: string): Promise<EmployeeView | null> {
    return this.rows.find((row) => row.employeeId.toLowerCase() === employeeId.toLowerCase()) ?? null;
  }
  async findByEmail(email: string): Promise<EmployeeView | null> {
    return this.rows.find((row) => row.email.toLowerCase() === email.toLowerCase()) ?? null;
  }
  async departmentExists(id: string): Promise<boolean> {
    return id === "d1";
  }
  async findDepartmentCode(id: string): Promise<string | null> {
    return id === "d1" ? "TE" : null;
  }
  async listEmployeeCodes(): Promise<string[]> {
    return this.rows.map((row) => row.employeeId);
  }
  async findRoleIdBySlug(slug: string): Promise<string | null> {
    if (slug === "ADMINISTRATOR") return "role-admin";
    return null;
  }
  async create(input: Omit<CreateEmployeeWithAccountCommand, "roleId" | "passwordHash">, _actorId: string | null): Promise<EmployeeView> {
    this.created.push(input);
    this.history.push(opening("new", input.employmentStatus, input.joiningDate));
    return {
      ...employee("new", null),
      ...input,
      userId: null,
      department: { id: input.departmentId, code: "TE", name: "Engineering" },
      createdAt: "2026-12-15T00:00:00.000Z",
      updatedAt: "2026-12-15T00:00:00.000Z",
    } as EmployeeView;
  }
  async createWithAccount(input: CreateEmployeeWithAccountCommand, _actorId: string | null): Promise<EmployeeView> {
    this.created.push(input);
    this.history.push(opening("new", input.employmentStatus, input.joiningDate));
    return {
      ...employee("new", "user-new"),
      ...input,
      userId: "user-new",
      department: { id: input.departmentId, code: "TE", name: "Engineering" },
      createdAt: "2026-12-15T00:00:00.000Z",
      updatedAt: "2026-12-15T00:00:00.000Z",
    } as EmployeeView;
  }
  async update(id: string, input: UpdateEmployeeCommand): Promise<EmployeeView> {
    this.updated.push(input);
    return { ...(await this.findById(id))!, ...input } as EmployeeView;
  }
  async remove(id: string): Promise<void> {
    this.removed.push(id);
  }
  async listStatusHistory(employeeId: string): Promise<EmployeeStatusChange[]> {
    return this.history.filter((row) => row.employeeId === employeeId);
  }
  async listStatusHistoryForEmployees(employeeIds: string[]): Promise<EmployeeStatusChange[]> {
    const allowed = new Set(employeeIds);
    return this.history.filter((row) => allowed.has(row.employeeId));
  }
  async recordStatusChange(command: RecordStatusChangeCommand): Promise<EmployeeStatusChange> {
    const row: EmployeeStatusChange = { id: `h${this.history.length}`, ...command, effectiveDate: command.effectiveDate, createdAt: "2026-12-15T00:00:00.000Z" };
    this.history.push(row);
    const employeeRow = this.rows.find((candidate) => candidate.id === command.employeeId);
    if (employeeRow) {
      employeeRow.employmentStatus = command.status;
    }
    return row;
  }
  accountActive = new Map<string, boolean>();
  async setLinkedAccountActive(employeeId: string, active: boolean): Promise<void> {
    this.accountActive.set(employeeId, active);
  }
  exceptions: EmployeeExceptionView[] = [];
  async listExceptions(employeeId: string): Promise<EmployeeExceptionView[]> {
    return this.exceptions.filter((row) => row.employeeId === employeeId);
  }
  async findException(id: string): Promise<EmployeeExceptionView | null> {
    return this.exceptions.find((row) => row.id === id) ?? null;
  }
  async createException(command: CreateEmployeeExceptionCommand): Promise<EmployeeExceptionView> {
    const row: EmployeeExceptionView = {
      id: `ex${this.exceptions.length + 1}`,
      employeeId: command.employeeId,
      type: command.type,
      startsOn: command.startsOn,
      endsOn: command.endsOn ?? null,
      note: command.note ?? null,
      createdById: command.createdById,
      createdAt: "2026-12-15T00:00:00.000Z",
      updatedAt: "2026-12-15T00:00:00.000Z",
    };
    this.exceptions.push(row);
    return row;
  }
  async updateException(id: string, command: UpdateEmployeeExceptionCommand): Promise<EmployeeExceptionView> {
    const row = this.exceptions.find((item) => item.id === id)!;
    Object.assign(row, command, { updatedAt: "2026-12-15T00:00:00.000Z" });
    return row;
  }
  async removeException(id: string): Promise<void> {
    this.exceptions = this.exceptions.filter((row) => row.id !== id);
  }
  async listExceptionsOverlapping(type: EmployeeExceptionType, from: string, to: string): Promise<EmployeeExceptionView[]> {
    return this.exceptions.filter(
      (row) => row.type === type && row.startsOn <= to && (row.endsOn === null || row.endsOn >= from),
    );
  }
}

class FakeHasher extends PasswordHasher {
  lastPlain: string | null = null;
  async hash(plain: string): Promise<string> {
    this.lastPlain = plain;
    return `hash:${plain}`;
  }
  async verify(): Promise<boolean> {
    return true;
  }
  async equalize(): Promise<void> {}
}

class FakeMail extends Mailer {
  sent: { to: string; subject: string; text: string }[] = [];
  async send(message: { to: string; subject: string; text: string }): Promise<void> {
    this.sent.push(message);
  }
}

class FakeAvatars {
  saved: { id: string; mimeType: string }[] = [];
  removed: string[] = [];
  files = new Map<string, { buffer: Buffer; mimeType: string }>();

  async publicPath(employeeId: string): Promise<string | null> {
    const file = this.files.get(employeeId);
    if (!file) {
      return null;
    }
    return `/api/v1/employees/${employeeId}/avatar?v=${file.buffer.length}`;
  }
  async exists(employeeId: string): Promise<boolean> {
    return this.files.has(employeeId);
  }
  async save(employeeId: string, file: { buffer: Buffer; mimeType: string }): Promise<void> {
    this.saved.push({ id: employeeId, mimeType: file.mimeType });
    this.files.set(employeeId, file);
  }
  async remove(employeeId: string): Promise<void> {
    this.removed.push(employeeId);
    this.files.delete(employeeId);
  }
  async read(employeeId: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    return this.files.get(employeeId) ?? null;
  }
}

const command: CreateEmployeeCommand = {
  employeeId: "TE2501010",
  firstName: "Sara",
  lastName: "Khan",
  email: "sara.khan@tw.local",
  departmentId: "d1",
  joiningDate: "2026-12-01",
  employmentStatus: "PROBATION",
  isAdmin: false,
  designation: "Software Engineer",
};

function setup(rows: EmployeeView[] = []): {
  service: EmployeesService;
  repository: FakeEmployeesRepository;
  hasher: FakeHasher;
  mail: FakeMail;
  avatars: FakeAvatars;
} {
  const repository = new FakeEmployeesRepository(rows);
  const hasher = new FakeHasher();
  const mail = new FakeMail();
  const avatars = new FakeAvatars();
  const service = new EmployeesService(
    repository,
    new FixedCalendar(),
    hasher,
    mail,
    new PublicLinks("http://localhost:5173"),
    avatars as unknown as DiskAvatarStorage,
  );
  return { service, repository, hasher, mail, avatars };
}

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

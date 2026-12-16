// Purpose: Cover the employee rules: the department must exist, an employee with a user account stays, an empty update changes nothing, and a status change follows the date rules and keeps the history.
// Boundary: An in-memory repository and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { EmployeesRepository } from "../repositories/employees.repository";
import { CreateEmployeeCommand, EmployeePage, EmployeeQuery, EmployeeStatusChange, EmployeeView, RecordStatusChangeCommand, UpdateEmployeeCommand } from "../types";
import { EmployeesService } from "./employees.service";

function employee(id: string, userId: string | null): EmployeeView {
  return {
    id,
    employeeId: "TE2501010",
    firstName: "Sara",
    lastName: "Khan",
    email: "sara.khan@tw.local",
    phoneNumber: null,
    designation: "Software Engineer",
    joiningDate: "2026-01-05",
    employmentStatus: "PERMANENT",
    department: { id: "d1", code: "TE", name: "Engineering" },
    userId,
    createdAt: "2026-12-15T00:00:00.000Z",
    updatedAt: "2026-12-15T00:00:00.000Z",
  };
}

class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }
}

function opening(employeeId: string, status: EmployeeView["employmentStatus"], date: string): EmployeeStatusChange {
  return { id: `h-${employeeId}-${date}`, employeeId, fromStatus: null, status, effectiveDate: date, reason: "Opening status", changedById: null, createdAt: "2026-12-15T00:00:00.000Z" };
}

class FakeEmployeesRepository extends EmployeesRepository {
  history: EmployeeStatusChange[] = [];
  created: CreateEmployeeCommand[] = [];
  updated: UpdateEmployeeCommand[] = [];
  removed: string[] = [];

  constructor(private readonly rows: EmployeeView[]) {
    super();
    this.history = rows.map((row) => opening(row.id, row.employmentStatus, row.joiningDate));
  }

  async list(query: EmployeeQuery): Promise<EmployeePage> {
    return { items: this.rows, page: query.page, pageSize: query.pageSize, total: this.rows.length };
  }
  async findById(id: string): Promise<EmployeeView | null> {
    return this.rows.find((row) => row.id === id) ?? null;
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
  async create(input: CreateEmployeeCommand): Promise<EmployeeView> {
    this.created.push(input);
    this.history.push(opening("new", input.employmentStatus, input.joiningDate));
    return { ...employee("new", null), ...input, department: { id: input.departmentId, code: "TE", name: "Engineering" } } as EmployeeView;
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
  async recordStatusChange(command: RecordStatusChangeCommand): Promise<EmployeeStatusChange> {
    const row: EmployeeStatusChange = { id: `h${this.history.length}`, ...command, effectiveDate: command.effectiveDate, createdAt: "2026-12-15T00:00:00.000Z" };
    this.history.push(row);
    const employeeRow = this.rows.find((candidate) => candidate.id === command.employeeId);
    if (employeeRow) {
      employeeRow.employmentStatus = command.status;
    }
    return row;
  }
}

const command: CreateEmployeeCommand = { employeeId: "TE2501010", firstName: "Sara", lastName: "Khan", email: "sara.khan@tw.local", departmentId: "d1", joiningDate: "2026-12-01", employmentStatus: "PROBATION" };

describe("EmployeesService.create and update", () => {
  it("creates an employee with no user account", async () => {
    const repository = new FakeEmployeesRepository([]);
    const created = await new EmployeesService(repository, new FixedCalendar()).create({ ...command, designation: "Software Engineer" }, null);
    assert.equal(created.userId, null);
    assert.equal(created.designation, "Software Engineer");
  });

  it("stores the joining date and the starting status with an opening history row", async () => {
    const repository = new FakeEmployeesRepository([employee("e1", null)]);
    const service = new EmployeesService(repository, new FixedCalendar());
    const created = await service.create(command, "u1");
    assert.equal(created.joiningDate, "2026-12-01");
    assert.equal(created.employmentStatus, "PROBATION");
    assert.deepEqual(
      repository.history.filter((row) => row.employeeId === "new").map((row) => [row.fromStatus, row.status, row.effectiveDate]),
      [[null, "PROBATION", "2026-12-01"]],
    );
    assert.equal((await service.update("e1", { joiningDate: "2026-02-01" })).joiningDate, "2026-02-01");
  });

  it("refuses an unknown department on create and on update", async () => {
    const repository = new FakeEmployeesRepository([employee("e1", null)]);
    const service = new EmployeesService(repository, new FixedCalendar());
    await assert.rejects(service.create({ ...command, departmentId: "nope" }, null), InvalidInputError);
    await assert.rejects(service.update("e1", { departmentId: "nope" }), InvalidInputError);
    assert.deepEqual(repository.created, []);
    assert.deepEqual(repository.updated, []);
  });

  it("changes the designation and clears the phone number", async () => {
    const repository = new FakeEmployeesRepository([employee("e1", null)]);
    const changed = await new EmployeesService(repository, new FixedCalendar()).update("e1", { designation: "Lead", phoneNumber: null });
    assert.equal(changed.designation, "Lead");
    assert.equal(changed.phoneNumber, null);
  });

  it("returns the employee unchanged for an empty update and reports an unknown id", async () => {
    const repository = new FakeEmployeesRepository([employee("e1", null)]);
    const service = new EmployeesService(repository, new FixedCalendar());
    assert.equal((await service.update("e1", {})).id, "e1");
    assert.deepEqual(repository.updated, []);
    await assert.rejects(service.update("missing", { firstName: "A" }), NotFoundError);
  });
});

describe("EmployeesService.remove", () => {
  it("refuses an employee that has a user account", async () => {
    const repository = new FakeEmployeesRepository([employee("e1", "u1")]);
    await assert.rejects(new EmployeesService(repository, new FixedCalendar()).remove("e1"), ConflictError);
    assert.deepEqual(repository.removed, []);
  });

  it("deletes an employee that has no user account", async () => {
    const repository = new FakeEmployeesRepository([employee("e1", null)]);
    await new EmployeesService(repository, new FixedCalendar()).remove("e1");
    assert.deepEqual(repository.removed, ["e1"]);
  });
});

describe("EmployeesService.changeStatus", () => {
  function setup(): { service: EmployeesService; repository: FakeEmployeesRepository } {
    const repository = new FakeEmployeesRepository([{ ...employee("e1", null), joiningDate: "2026-01-05", employmentStatus: "PROBATION" }]);
    return { service: new EmployeesService(repository, new FixedCalendar()), repository };
  }

  it("moves probation to permanent as of today and keeps both rows in the history", async () => {
    const { service, repository } = setup();
    const change = await service.changeStatus("e1", { status: "PERMANENT", reason: "Probation completed" }, "u1");
    assert.deepEqual([change.fromStatus, change.status, change.effectiveDate, change.reason, change.changedById], ["PROBATION", "PERMANENT", "2026-12-15", "Probation completed", "u1"]);
    assert.equal((await service.get("e1")).employmentStatus, "PERMANENT");
    assert.deepEqual((await service.statusHistory("e1")).map((row) => row.status), ["PROBATION", "PERMANENT"]);
    assert.equal(repository.history.length, 2);
  });

  it("records a resignation and a termination on a given past date", async () => {
    const { service } = setup();
    const resigned = await service.changeStatus("e1", { status: "RESIGNED", effectiveDate: "2026-12-10" }, null);
    assert.equal(resigned.status, "RESIGNED");
    assert.equal((await service.get("e1")).employmentStatus, "RESIGNED");
    const terminated = await service.changeStatus("e1", { status: "TERMINATED", effectiveDate: "2026-12-10" }, null);
    assert.equal(terminated.fromStatus, "RESIGNED");
  });

  it("refuses the status the employee already has", async () => {
    const { service } = setup();
    await assert.rejects(service.changeStatus("e1", { status: "PROBATION" }, null), ConflictError);
  });

  it("refuses a date in the future, before the joining date, or before the previous change", async () => {
    const { service, repository } = setup();
    await assert.rejects(service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-12-16" }, null), InvalidInputError);
    await assert.rejects(service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-01-04" }, null), InvalidInputError);
    await service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-06-01" }, null);
    await assert.rejects(service.changeStatus("e1", { status: "RESIGNED", effectiveDate: "2026-05-31" }, null), InvalidInputError);
    await service.changeStatus("e1", { status: "RESIGNED", effectiveDate: "2026-06-01" }, null);
    assert.equal(repository.history.length, 3);
  });

  it("reports an unknown employee", async () => {
    const { service } = setup();
    await assert.rejects(service.changeStatus("missing", { status: "RESIGNED" }, null), NotFoundError);
    await assert.rejects(service.statusHistory("missing"), NotFoundError);
  });

  it("keeps the joining date before the first status change", async () => {
    const { service } = setup();
    await service.changeStatus("e1", { status: "PERMANENT", effectiveDate: "2026-06-01" }, null);
    await assert.rejects(service.update("e1", { joiningDate: "2026-06-02" }), InvalidInputError);
    assert.equal((await service.update("e1", { joiningDate: "2026-06-01" })).joiningDate, "2026-06-01");
  });
});

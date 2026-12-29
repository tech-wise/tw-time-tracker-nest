// Purpose: Shared in-memory employee fakes for EmployeesService specs.
// Boundary: Stands in for PostgreSQL, hashing, mail, avatar storage, and the clock. No HTTP.
import { CompanyCalendar } from "../../../common/company-calendar";
import { PublicLinks } from "../../../mail/transactional-email";
import { Mailer, PasswordHasher } from "../../auth/adapters/ports";
import { AvatarStorage } from "../adapters/avatar-storage";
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

export class FixedCalendar extends CompanyCalendar {
  today(): string {
    return "2026-12-15";
  }

  dateOf(instant: Date): string {
    return instant.toISOString().slice(0, 10);
  }
}

export function employee(id: string, userId: string | null): EmployeeView {
  return {
    id,
    employeeId: "TE2501010",
    employeeNumber: 1,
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

export class FakeEmployeesRepository extends EmployeesRepository {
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
  async findByEmployeeNumber(employeeNumber: number): Promise<EmployeeView | null> {
    return this.rows.find((row) => row.employeeNumber === employeeNumber) ?? null;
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

export class FakeHasher extends PasswordHasher {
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

export class FakeMail extends Mailer {
  sent: { to: string; subject: string; text: string }[] = [];
  async send(message: { to: string; subject: string; text: string }): Promise<void> {
    this.sent.push(message);
  }
}

export class FakeAvatars extends AvatarStorage {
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

export const command: CreateEmployeeCommand = {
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

export function setup(rows: EmployeeView[] = []): {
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
    avatars,
  );
  return { service, repository, hasher, mail, avatars };
}

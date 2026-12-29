// Purpose: Declare the employee view, the employment statuses, the status history, the list page, and the commands that create and change an employee.
// Boundary: No Prisma models and no HTTP types. Dates travel as ISO strings. Creating an employee also creates a linked login (same email).
export const EMPLOYMENT_STATUSES = ["PERMANENT", "CONTRACT", "PROBATION", "TERMINATED", "RESIGNED"] as const;

export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

// An employee in one of these has left. Only a holder of attendance.read_former can read a leaver's attendance or correct days they were employed.
export const LEFT_STATUSES = ["TERMINATED", "RESIGNED"] as const satisfies readonly EmploymentStatus[];

// A new employee starts in one of these. TERMINATED and RESIGNED arrive later through a status change.
export const STARTING_STATUSES = ["PERMANENT", "CONTRACT", "PROBATION"] as const satisfies readonly EmploymentStatus[];

export type EmployeeDepartment = {
  id: string;
  code: string;
  name: string;
};

export type EmergencyContactView = {
  firstName: string | null;
  lastName: string | null;
  phoneNumber: string;
  contactEmployeeCode: string | null;
  relationship: string | null;
};

export type EmployeeView = {
  id: string;
  employeeId: string;
  // Assigned by the database and never changed. It is the user ID on the attendance machine.
  employeeNumber: number;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string | null;
  designation: string;
  joiningDate: string;
  employmentStatus: EmploymentStatus;
  department: EmployeeDepartment;
  // Login user id when a User row shares this email; null when the employee has no login.
  userId: string | null;
  emergencyContact: EmergencyContactView | null;
  // Derived from disk storage, with a version query that changes when the file is replaced. Null when no avatar file exists. Not a column on employees.
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EmergencyContactInput = {
  firstName?: string | null;
  lastName?: string | null;
  phoneNumber: string;
  contactEmployeeCode?: string | null;
  relationship?: string | null;
};

export type AvatarFile = {
  buffer: Buffer;
  mimeType: string;
};

export type CreateEmployeeCommand = {
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string;
  departmentId: string;
  joiningDate: string;
  employmentStatus: EmploymentStatus;
  // true → create ADMINISTRATOR login with the employee; false → employee only (no user). CEO is never set from create.
  isAdmin: boolean;
  phoneNumber?: string | null;
  designation: string;
  emergencyContact?: EmergencyContactInput | null;
};

// What the repository stores when opening an employee with a login in one transaction.
export type CreateEmployeeWithAccountCommand = Omit<CreateEmployeeCommand, "isAdmin"> & {
  roleId: string;
  passwordHash: string;
};

// The business employee id is fixed once the employee exists. The status changes only through a status change, so the history stays complete.
export type UpdateEmployeeCommand = Partial<Omit<CreateEmployeeCommand, "employeeId" | "employmentStatus" | "isAdmin">> & {
  // null clears the emergency contact; undefined leaves it unchanged.
  emergencyContact?: EmergencyContactInput | null;
};

// One row of status history. fromStatus is null on the opening row.
export type EmployeeStatusChange = {
  id: string;
  employeeId: string;
  fromStatus: EmploymentStatus | null;
  status: EmploymentStatus;
  effectiveDate: string;
  reason: string | null;
  changedById: string | null;
  createdAt: string;
};

// What a caller asks for. The service fills in the date when it is missing.
export type ChangeStatusCommand = {
  status: EmploymentStatus;
  effectiveDate?: string;
  reason?: string | null;
};

// What the repository stores. fromStatus guards against two changes racing.
export type RecordStatusChangeCommand = {
  employeeId: string;
  fromStatus: EmploymentStatus;
  status: EmploymentStatus;
  effectiveDate: string;
  reason: string | null;
  changedById: string | null;
};

export const EMPLOYEE_SORT_FIELDS = ["employeeId", "name", "department", "designation", "status", "login"] as const;
export type EmployeeSortField = (typeof EMPLOYEE_SORT_FIELDS)[number];
export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export type EmployeeQuery = {
  page: number;
  pageSize: number;
  departmentId?: string;
  departmentIds?: string[];
  employeeIds?: string[];
  employmentStatus?: EmploymentStatus;
  // Leaves out employees with any of these statuses.
  excludeEmploymentStatuses?: readonly EmploymentStatus[];
  // Leaves out employees whose linked login has any of these role slugs (e.g. CEO).
  excludeRoleSlugs?: readonly string[];
  search?: string;
  sortBy?: EmployeeSortField;
  sortDir?: SortDirection;
};

export type EmployeePage = {
  items: EmployeeView[];
  page: number;
  pageSize: number;
  total: number;
};

// ATTENDANCE_WITHOUT_TIMES: attendance is optional on the covered days. When it is marked, no check-in/out is stored.
// SALARY_OUTSIDE_SYSTEM: payroll skips the employee for every month the dates touch. Attendance is not affected.
export const EMPLOYEE_EXCEPTION_TYPES = ["ATTENDANCE_WITHOUT_TIMES", "SALARY_OUTSIDE_SYSTEM"] as const;

export type EmployeeExceptionType = (typeof EMPLOYEE_EXCEPTION_TYPES)[number];

export type EmployeeExceptionView = {
  id: string;
  employeeId: string;
  type: EmployeeExceptionType;
  startsOn: string;
  // null = permanent / open-ended
  endsOn: string | null;
  note: string | null;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateEmployeeExceptionCommand = {
  employeeId: string;
  type: EmployeeExceptionType;
  startsOn: string;
  endsOn?: string | null;
  note?: string | null;
  createdById: string | null;
};

export type UpdateEmployeeExceptionCommand = {
  startsOn?: string;
  endsOn?: string | null;
  note?: string | null;
};

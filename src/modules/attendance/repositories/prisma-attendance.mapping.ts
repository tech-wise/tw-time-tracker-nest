// Purpose: Map attendance Prisma rows to views and share roster filters used by attendance queries.
// Boundary: No database calls. Query files import these helpers.
import { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../../common/calendar";
import { ROLES_RULES } from "../../../config/roles.rules";
import {
  AttendanceCommentView,
  AttendanceLogSortField,
  AttendanceRecordView,
  AttendanceSortDirection,
  AttendanceSource,
  AttendanceStatus,
  DailyAttendanceEmployee,
} from "../types";

// CEO calculates payroll and is omitted from workforce attendance lists and dashboard marks.
export const notCeoEmployee: Prisma.EmployeeWhereInput = {
  NOT: { user: { is: { role: { slug: ROLES_RULES.ceoRoleSlug } } } },
};

// True in SQL when the employee need not be marked on that day. Pass column references, such as r.id and e.day.
export function markOptionalOn(employeeId: Prisma.Sql, day: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1
    FROM employee_exceptions ex
    WHERE ex.employee_id = ${employeeId}
      AND ex.type = 'ATTENDANCE_WITHOUT_TIMES'
      AND ex.starts_on <= ${day}
      AND (ex.ends_on IS NULL OR ex.ends_on >= ${day})
  )`;
}

export const withMarker = {
  markedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
} satisfies Prisma.AttendanceRecordInclude;

export const withLogEmployee = {
  ...withMarker,
  employee: {
    select: {
      id: true,
      employeeId: true,
      firstName: true,
      lastName: true,
      designation: true,
      department: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.AttendanceRecordInclude;

export const withCommentAuthor = {
  author: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
  attendanceRecord: { select: { id: true, employeeId: true, date: true } },
} satisfies Prisma.AttendanceCommentInclude;

type AttendanceRow = Prisma.AttendanceRecordGetPayload<{ include: typeof withMarker }>;
type CommentRow = Prisma.AttendanceCommentGetPayload<{ include: typeof withCommentAuthor }>;
type LogRow = Prisma.AttendanceRecordGetPayload<{ include: typeof withLogEmployee }>;

export function logOrderBy(
  sortBy?: AttendanceLogSortField,
  sortDir?: AttendanceSortDirection,
): Prisma.AttendanceRecordOrderByWithRelationInput[] {
  const dir = sortDir === "asc" ? "asc" : sortDir === "desc" ? "desc" : "desc";
  switch (sortBy) {
    case "date":
      return [{ date: dir }, { employee: { employeeId: "asc" } }];
    case "employeeId":
      return [{ employee: { employeeId: dir } }, { date: "desc" }];
    case "name":
      return [{ employee: { firstName: dir } }, { employee: { lastName: dir } }, { date: "desc" }];
    case "department":
      return [{ employee: { department: { name: dir } } }, { date: "desc" }];
    case "designation":
      return [{ employee: { designation: dir } }, { date: "desc" }];
    case "status":
      return [{ status: dir }, { date: "desc" }];
    case "checkIn":
      return [{ checkInAt: { sort: dir, nulls: "last" } }, { date: "desc" }];
    case "checkOut":
      return [{ checkOutAt: { sort: dir, nulls: "last" } }, { date: "desc" }];
    case "source":
      return [{ source: dir }, { date: "desc" }];
    default:
      return [{ date: "desc" }, { employee: { employeeId: "asc" } }];
  }
}

// The marker's employee name, or the login email when the user has no employee row.
export function recordView(row: AttendanceRow): AttendanceRecordView {
  const marker = row.markedBy;
  const name = marker?.employee ? `${marker.employee.firstName} ${marker.employee.lastName}` : marker?.email;
  return {
    employeeId: row.employeeId,
    date: fromDbDate(row.date),
    status: row.status as AttendanceStatus,
    note: row.note,
    source: row.source as AttendanceSource,
    checkInAt: row.checkInAt ? row.checkInAt.toISOString() : null,
    checkOutAt: row.checkOutAt ? row.checkOutAt.toISOString() : null,
    markedBy: marker && name ? { id: marker.id, name } : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function commentView(row: CommentRow): AttendanceCommentView {
  const author = row.author;
  const name = author.employee ? `${author.employee.firstName} ${author.employee.lastName}` : author.email;
  return {
    id: row.id,
    attendanceRecordId: row.attendanceRecordId,
    employeeId: row.attendanceRecord.employeeId,
    date: fromDbDate(row.attendanceRecord.date),
    body: row.body,
    author: { id: author.id, name },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function logEmployeeView(row: LogRow): DailyAttendanceEmployee {
  return {
    id: row.employee.id,
    employeeId: row.employee.employeeId,
    firstName: row.employee.firstName,
    lastName: row.employee.lastName,
    designation: row.employee.designation,
    department: row.employee.department,
  };
}

export function mapEmployeeRow(row: {
  employee_uuid: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  designation: string;
  department_id: string | null;
  department_code: string | null;
  department_name: string | null;
}): DailyAttendanceEmployee {
  return {
    id: row.employee_uuid,
    employeeId: row.employee_code,
    firstName: row.first_name,
    lastName: row.last_name,
    designation: row.designation,
    department:
      row.department_id && row.department_code && row.department_name
        ? { id: row.department_id, code: row.department_code, name: row.department_name }
        : { id: "", code: "", name: "" },
  };
}

export function rangeEmployeeWhere(
  from: string,
  to: string,
  options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
): Prisma.AttendanceRecordWhereInput {
  const excludeIds = options?.excludeEmployeeIds && options.excludeEmployeeIds.length > 0 ? options.excludeEmployeeIds : null;
  return {
    date: { gte: toDbDate(from), lte: toDbDate(to) },
    employee: {
      ...notCeoEmployee,
      ...(options?.excludeEmploymentStatuses
        ? { employmentStatus: { notIn: [...options.excludeEmploymentStatuses] } }
        : {}),
      ...(excludeIds ? { id: { notIn: [...excludeIds] } } : {}),
    },
  };
}

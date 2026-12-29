// Purpose: Show employee success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty } from "@nestjs/swagger";
import {
  EMPLOYEE_EXCEPTION_TYPES,
  EMPLOYMENT_STATUSES,
  EmergencyContactView,
  EmployeeDepartment,
  EmployeeExceptionType,
  EmployeeExceptionView,
  EmployeePage,
  EmployeeStatusChange,
  EmployeeView,
  EmploymentStatus,
} from "../types";

export class EmergencyContactResponse implements EmergencyContactView {
  @ApiProperty({ nullable: true, type: String, example: "Ali" })
  firstName!: string | null;

  @ApiProperty({ nullable: true, type: String, example: "Khan" })
  lastName!: string | null;

  @ApiProperty({ example: "+923001110099" })
  phoneNumber!: string;

  @ApiProperty({ nullable: true, type: String, example: "TE2501099" })
  contactEmployeeCode!: string | null;

  @ApiProperty({ nullable: true, type: String, example: "Brother", description: "How the contact is related to the employee. null when it was not given." })
  relationship!: string | null;
}

export class EmployeeDepartmentResponse implements EmployeeDepartment {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE" })
  code!: string;

  @ApiProperty({ example: "Engineering" })
  name!: string;
}

export class NextEmployeeIdResponse {
  @ApiProperty({ example: "TE2612011", description: "Suggested business id: department code + joining year + joining month + next department number." })
  employeeId!: string;
}

export class EmployeeResponse implements EmployeeView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE2501010" })
  employeeId!: string;

  @ApiProperty({ example: 12, description: "Assigned automatically and never changed. Enter it as the user ID when registering the employee on the attendance machine." })
  employeeNumber!: number;

  @ApiProperty({ example: "Sara" })
  firstName!: string;

  @ApiProperty({ example: "Khan" })
  lastName!: string;

  @ApiProperty({ example: "sara.khan@tw.local" })
  email!: string;

  @ApiProperty({ nullable: true, type: String, example: "+923001110010" })
  phoneNumber!: string | null;

  @ApiProperty({ nullable: true, type: String, example: "Software Engineer" })
  designation!: string;

  @ApiProperty({ example: "2026-12-01", description: "First working day, YYYY-MM-DD." })
  joiningDate!: string;

  @ApiProperty({ enum: EMPLOYMENT_STATUSES, example: "PROBATION" })
  employmentStatus!: EmploymentStatus;

  @ApiProperty({ type: EmployeeDepartmentResponse })
  department!: EmployeeDepartmentResponse;

  @ApiProperty({ nullable: true, type: String, format: "uuid", description: "Login user id when a User shares this email; null when the employee has no login." })
  userId!: string | null;

  @ApiProperty({ nullable: true, type: () => EmergencyContactResponse, description: "Emergency contact when set." })
  emergencyContact!: EmergencyContactResponse | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: "/api/v1/employees/3f1c0b4e-6a2d-4f7a-9c1e-8b0d2a6e5f41/avatar?v=1735000000000-5625",
    description: "Path to GET the avatar when one was uploaded. The v query changes when the file is replaced. null when none. Not stored on the employees table.",
  })
  avatarUrl!: string | null;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class EmployeePageResponse implements EmployeePage {
  @ApiProperty({ type: [EmployeeResponse] })
  items!: EmployeeResponse[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 7, description: "Employees that match the filters, across all pages." })
  total!: number;
}

export class EmployeeStatusChangeResponse implements EmployeeStatusChange {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  employeeId!: string;

  @ApiProperty({ enum: EMPLOYMENT_STATUSES, nullable: true, type: String, example: "PROBATION", description: "Null on the opening row." })
  fromStatus!: EmploymentStatus | null;

  @ApiProperty({ enum: EMPLOYMENT_STATUSES, example: "PERMANENT" })
  status!: EmploymentStatus;

  @ApiProperty({ example: "2026-12-15", description: "The day the status took effect, YYYY-MM-DD." })
  effectiveDate!: string;

  @ApiProperty({ nullable: true, type: String, example: "Probation completed" })
  reason!: string | null;

  @ApiProperty({ format: "uuid", nullable: true, type: String, description: "The user who recorded the change. Null for the seed or after that user was deleted." })
  changedById!: string | null;

  @ApiProperty({ example: "2026-12-15T11:20:00.000Z" })
  createdAt!: string;
}

export class EmployeeStatusHistoryResponse {
  @ApiProperty({ type: [EmployeeStatusChangeResponse], description: "Oldest first. The last item is the current status." })
  items!: EmployeeStatusChangeResponse[];
}

export class EmployeeExceptionResponse implements EmployeeExceptionView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  employeeId!: string;

  @ApiProperty({ enum: EMPLOYEE_EXCEPTION_TYPES, example: "ATTENDANCE_WITHOUT_TIMES" })
  type!: EmployeeExceptionType;

  @ApiProperty({ example: "2026-01-01" })
  startsOn!: string;

  @ApiProperty({ example: "2026-03-31", nullable: true, type: String, description: "null means permanent / open-ended." })
  endsOn!: string | null;

  @ApiProperty({ nullable: true, type: String, example: "CEO — salary handled outside payroll" })
  note!: string | null;

  @ApiProperty({ format: "uuid", nullable: true, type: String })
  createdById!: string | null;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class EmployeeExceptionListResponse {
  @ApiProperty({ type: [EmployeeExceptionResponse], description: "Newest start first." })
  items!: EmployeeExceptionResponse[];
}

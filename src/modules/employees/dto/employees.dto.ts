// Purpose: Validate the employee request bodies, the status change body, and the list query.
// Boundary: Shape checks only. Whether the department exists and whether the id or email is free are decided in the service and repository.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, Validate, ValidateIf, ValidateNested, ValidatorConstraint, ValidatorConstraintInterface } from "class-validator";
import { toStringList } from "../../../common/query-lists";
import { IsIsoDate } from "../../../common/iso-date.validator";
import { PAGINATION_RULES } from "../../../config/pagination.rules";
import { EMPLOYEE_EXCEPTION_TYPES, EMPLOYEE_SORT_FIELDS, EMPLOYMENT_STATUSES, EmployeeExceptionType, EmployeeSortField, EmploymentStatus, SORT_DIRECTIONS, STARTING_STATUSES, SortDirection } from "../types";

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);
const trimmedUpper = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim().toUpperCase() : value);
const trimmedLower = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim().toLowerCase() : value);
const trimmedOrNull = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() || null : value);

const PHONE = /^\+?[0-9]{7,15}$/;
const PHONE_MESSAGE = "phoneNumber must be 7 to 15 digits with an optional leading +";

export class EmergencyContactDto {
  @ApiPropertyOptional({ type: String, example: "Ali", nullable: true, description: "Up to 100 characters. A blank value is stored as null." })
  @IsOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(100)
  firstName?: string | null;

  @ApiPropertyOptional({ type: String, example: "Khan", nullable: true, description: "Up to 100 characters. A blank value is stored as null." })
  @IsOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(100)
  lastName?: string | null;

  @ApiProperty({ example: "+923001110099" })
  @Transform(trimmed)
  @IsString()
  @Matches(PHONE, { message: PHONE_MESSAGE })
  phoneNumber!: string;

  @ApiPropertyOptional({ example: "TE2501099", nullable: true, description: "Optional business employee id of the contact." })
  @IsOptional()
  @Transform(trimmedUpper)
  @IsString()
  @Matches(/^[A-Z0-9]{3,20}$/, { message: "contactEmployeeCode must be 3 to 20 letters or digits" })
  contactEmployeeCode?: string | null;

  @ApiPropertyOptional({
    type: String,
    example: "Brother",
    nullable: true,
    maxLength: 20,
    description: "Optional relationship to the employee, as free text up to 20 characters. A blank value is stored as null.",
  })
  @IsOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(20)
  relationship?: string | null;
}

// A phone number alone does not say who the contact is.
@ValidatorConstraint({ name: "identifiedContact", async: false })
export class IdentifiedContactConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== "object" || value === null) {
      return true;
    }
    const { firstName, lastName, relationship } = value as EmergencyContactDto;
    return Boolean(firstName || lastName || relationship);
  }

  defaultMessage(): string {
    return "emergencyContact must have a first name, a last name, or a relationship";
  }
}

export class CreateEmployeeDto {
  @ApiProperty({ example: "TE2501010", description: "Business id. Upper-case letters and digits, 3 to 20. It cannot change later." })
  @Transform(trimmedUpper)
  @IsString()
  @Matches(/^[A-Z0-9]{3,20}$/, { message: "employeeId must be 3 to 20 letters or digits" })
  employeeId!: string;

  @ApiProperty({ example: "Sara" })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName!: string;

  @ApiProperty({ example: "Khan" })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName!: string;

  @ApiProperty({ example: "sara.khan@tw.local" })
  @Transform(trimmedLower)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ format: "uuid", description: "An existing department id." })
  @IsUUID()
  departmentId!: string;

  @ApiProperty({ example: "2026-12-01", description: "First working day, written as YYYY-MM-DD. Must not be after today in APP_TIMEZONE." })
  @IsIsoDate()
  joiningDate!: string;

  @ApiProperty({ enum: STARTING_STATUSES, example: "PROBATION", description: "The status on the joining date. TERMINATED and RESIGNED are set later with POST /employees/{id}/status." })
  @IsIn(STARTING_STATUSES)
  employmentStatus!: EmploymentStatus;

  @ApiPropertyOptional({ example: false, default: false, description: "true creates an ADMINISTRATOR login (user + employee). false creates an employee only (no login). CEO accounts are seed-only and cannot be created here." })
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true" || value === 1 || value === "1")
  @IsBoolean()
  isAdmin: boolean = false;

  @ApiPropertyOptional({ example: "+923001110010", nullable: true })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(PHONE, { message: PHONE_MESSAGE })
  phoneNumber?: string | null;

  @ApiProperty({ example: "Software Engineer", description: "Free-text job title, 1 to 100 characters." })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  designation!: string;

  @ApiPropertyOptional({ type: () => EmergencyContactDto, description: "Optional emergency contact stored with the employee. Needs phoneNumber and at least one of firstName, lastName, or relationship." })
  @IsOptional()
  @ValidateNested()
  @Validate(IdentifiedContactConstraint)
  @Type(() => EmergencyContactDto)
  emergencyContact?: EmergencyContactDto;
}

export class UpdateEmployeeDto {
  @ApiPropertyOptional({ example: "Sara" })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({ example: "Khan" })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({ example: "sara.khan@tw.local", description: "Also changes the login email when the employee has a user account." })
  @IsOptional()
  @Transform(trimmedLower)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ format: "uuid" })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ example: "2026-12-01", description: "Also moves the opening status row. It cannot pass the first status change, and it must not be after today in APP_TIMEZONE." })
  @IsOptional()
  @IsIsoDate()
  joiningDate?: string;

  @ApiPropertyOptional({ example: "+923001110010", nullable: true, description: "null clears the number." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(PHONE, { message: PHONE_MESSAGE })
  phoneNumber?: string | null;

  @ApiPropertyOptional({ example: "Senior Software Engineer", description: "Free-text job title, 1 to 100 characters. Cannot be cleared." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  designation?: string;

  @ApiPropertyOptional({
    type: () => EmergencyContactDto,
    nullable: true,
    description: "Replace the emergency contact. null removes it. Needs phoneNumber and at least one of firstName, lastName, or relationship.",
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @ValidateNested()
  @Validate(IdentifiedContactConstraint)
  @Type(() => EmergencyContactDto)
  emergencyContact?: EmergencyContactDto | null;
}

export class ChangeEmployeeStatusDto {
  @ApiProperty({ enum: EMPLOYMENT_STATUSES, example: "PERMANENT", description: "Must differ from the current status." })
  @IsIn(EMPLOYMENT_STATUSES)
  status!: EmploymentStatus;

  @ApiPropertyOptional({ example: "2026-12-15", description: "The day the change takes effect. Defaults to today. Not in the future, not before the joining date, not before the previous change." })
  @IsOptional()
  @IsIsoDate()
  effectiveDate?: string;

  @ApiPropertyOptional({ example: "Probation completed", nullable: true, description: "Up to 255 characters." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  reason?: string | null;
}

export class NextEmployeeIdQueryDto {
  @ApiProperty({ format: "uuid", description: "Department whose code starts the generated id." })
  @IsUUID()
  departmentId!: string;

  @ApiProperty({ example: "2026-12-01", description: "Joining date, written as YYYY-MM-DD. Year and month become YY and MM. Must not be after today in APP_TIMEZONE." })
  @IsIsoDate()
  joiningDate!: string;
}

export class ListEmployeesQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: PAGINATION_RULES.defaultPageSize, minimum: 1, maximum: PAGINATION_RULES.maxPageSize })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGINATION_RULES.maxPageSize)
  pageSize: number = PAGINATION_RULES.defaultPageSize;

  @ApiPropertyOptional({ format: "uuid", description: "Only employees in this department (legacy). Prefer departmentIds." })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({
    type: [String],
    format: "uuid",
    description: "One or more department ids. Repeat the query param or pass a comma-separated list.",
  })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsUUID("4", { each: true })
  departmentIds?: string[];

  @ApiPropertyOptional({ enum: EMPLOYMENT_STATUSES, description: "Only employees with this employment status." })
  @IsOptional()
  @IsIn(EMPLOYMENT_STATUSES)
  employmentStatus?: EmploymentStatus;

  @ApiPropertyOptional({ example: "sara", description: "Words matched against employee id, first name, and last name, ignoring case. Every word must match." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: EMPLOYEE_SORT_FIELDS, description: "Column to sort by. Defaults to employeeId." })
  @IsOptional()
  @IsIn(EMPLOYEE_SORT_FIELDS)
  sortBy?: EmployeeSortField;

  @ApiPropertyOptional({ enum: SORT_DIRECTIONS, default: "asc" })
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  sortDir?: SortDirection;
}

export class CreateEmployeeExceptionDto {
  @ApiProperty({
    enum: EMPLOYEE_EXCEPTION_TYPES,
    example: "ATTENDANCE_WITHOUT_TIMES",
    description: "ATTENDANCE_WITHOUT_TIMES makes attendance optional on the covered days. When it is marked, no check-in/out is stored. SALARY_OUTSIDE_SYSTEM leaves the employee out of payroll for every month the dates touch.",
  })
  @IsIn(EMPLOYEE_EXCEPTION_TYPES)
  type!: EmployeeExceptionType;

  @ApiProperty({ example: "2026-01-01", description: "First day the exception applies (YYYY-MM-DD)." })
  @IsIsoDate()
  startsOn!: string;

  @ApiPropertyOptional({
    example: "2026-03-31",
    nullable: true,
    description: "Last day the exception applies. Omit or null for a permanent exception.",
  })
  @IsOptional()
  @IsIsoDate()
  endsOn?: string | null;

  @ApiPropertyOptional({ example: "CEO — salary handled outside payroll", nullable: true })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  note?: string | null;
}

export class UpdateEmployeeExceptionDto {
  @ApiPropertyOptional({ example: "2026-01-01" })
  @IsOptional()
  @IsIsoDate()
  startsOn?: string;

  @ApiPropertyOptional({
    example: "2026-03-31",
    nullable: true,
    description: "Last day the exception applies. null makes it permanent.",
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsIsoDate()
  endsOn?: string | null;

  @ApiPropertyOptional({ example: "Temporary senior travel exception", nullable: true })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  note?: string | null;
}

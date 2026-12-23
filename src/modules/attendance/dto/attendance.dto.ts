// Purpose: Validate attendance request bodies and queries.
// Boundary: Shape checks only. Whether the employee exists and whether a range is allowed are decided in the service.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import { toStringList } from "../../../common/query-lists";
import { IsIsoDate } from "../../../common/iso-date.validator";
import { PAGINATION_RULES } from "../../../config/pagination.rules";
import {
  ATTENDANCE_LOG_SORT_FIELDS,
  ATTENDANCE_SORT_DIRECTIONS,
  ATTENDANCE_STATUSES,
  AttendanceLogSortField,
  AttendanceSortDirection,
  AttendanceStatus,
  DASHBOARD_CARD_KEYS,
  DASHBOARD_CARD_SORT_FIELDS,
  DASHBOARD_INSIGHT_PERIODS,
  DASHBOARD_INSIGHT_SORT_FIELDS,
  DASHBOARD_PERIODS,
  DashboardCardKey,
  DashboardCardSortField,
  DashboardInsightMetric,
  DashboardInsightPeriod,
  DashboardInsightSortField,
  DashboardPeriod,
  UNMARKED_SORT_FIELDS,
  UnmarkedSortField,
} from "../types";

const DASHBOARD_INSIGHT_METRICS = ["arrival", "departure", "duration"] as const;

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);
const clock = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== "string") return value;
  const next = value.trim();
  return next === "" ? undefined : next;
};

export class MarkAttendanceDto {
  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "FULL_WFH", description: "GET /attendance/statuses lists each code with its label." })
  @IsIn(ATTENDANCE_STATUSES)
  status!: AttendanceStatus;

  @ApiPropertyOptional({ example: "Sick leave", nullable: true, description: "Up to 255 characters. Omitting it clears an earlier note." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  note?: string | null;

  @ApiPropertyOptional({
    example: "09:00",
    description: "Check-in as HH:MM in the company time zone. Send both times or neither. A non-leave mark with neither time uses 09:00–18:00. Leave stores no times unless both are sent.",
  })
  @IsOptional()
  @Transform(clock)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "checkInTime must be HH:MM" })
  checkInTime?: string;

  @ApiPropertyOptional({
    example: "18:00",
    description: "Check-out as HH:MM in the company time zone. Send both times or neither.",
  })
  @IsOptional()
  @Transform(clock)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "checkOutTime must be HH:MM" })
  checkOutTime?: string;
}

export class BulkMarkAttendanceDto {
  @ApiProperty({ example: "2026-12-15", description: "Company calendar day to mark for every listed employee." })
  @IsIsoDate()
  date!: string;

  @ApiProperty({
    type: [String],
    format: "uuid",
    description: "Employee ids to mark. Duplicates are ignored. At least one id; at most 100 distinct ids.",
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID("4", { each: true })
  employeeIds!: string[];

  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "FULL_ONSITE", description: "Applied to every successfully marked employee." })
  @IsIn(ATTENDANCE_STATUSES)
  status!: AttendanceStatus;

  @ApiPropertyOptional({ example: "Team offsite", nullable: true, description: "Up to 255 characters. Omitting it clears an earlier note." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  note?: string | null;

  @ApiPropertyOptional({
    example: "09:00",
    description: "Same check-in rules as single mark: both times or neither. Non-leave with neither uses 09:00–18:00.",
  })
  @IsOptional()
  @Transform(clock)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "checkInTime must be HH:MM" })
  checkInTime?: string;

  @ApiPropertyOptional({
    example: "18:00",
    description: "Check-out as HH:MM in the company time zone. Send both times or neither.",
  })
  @IsOptional()
  @Transform(clock)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "checkOutTime must be HH:MM" })
  checkOutTime?: string;
}

export class AddAttendanceCommentDto {
  @ApiProperty({ example: "Arrived late due to traffic; approved half day.", description: "Up to 1000 characters." })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  body!: string;
}

export class UpdateAttendanceCommentDto {
  @ApiProperty({ example: "Corrected: approved as present after discussion.", description: "Up to 1000 characters." })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  body!: string;
}

export class EmployeeAttendanceQueryDto {
  @ApiPropertyOptional({ example: "2026-12-01", description: "First day to read. Defaults to 30 days before `to`." })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-12-15", description: "Last day to read. Defaults to today in the company time zone." })
  @IsOptional()
  @IsIsoDate()
  to?: string;
}

export class DailyAttendanceQueryDto {
  @ApiPropertyOptional({ example: "2026-12-15", description: "Defaults to today in the company time zone." })
  @IsOptional()
  @IsIsoDate()
  date?: string;

  @ApiPropertyOptional({ format: "uuid", description: "Single department (legacy). Prefer departmentIds." })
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

  @ApiPropertyOptional({
    type: [String],
    format: "uuid",
    description: "One or more employee ids. Repeat the query param or pass a comma-separated list.",
  })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsUUID("4", { each: true })
  employeeIds?: string[];

  @ApiPropertyOptional({
    enum: ATTENDANCE_STATUSES,
    isArray: true,
    description: "Only rows marked with these statuses (unmarked employees are omitted when set). Repeat or comma-separated.",
  })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsIn(ATTENDANCE_STATUSES, { each: true })
  statuses?: AttendanceStatus[];

  @ApiPropertyOptional({ example: "sara", description: "Words matched against employee id and name. Every word must match." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(100)
  search?: string;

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
}

export class UnmarkedAttendanceQueryDto {
  @ApiPropertyOptional({ example: "2026-12-01", description: "Defaults to the first day of the current month in the company time zone." })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-12-15", description: "Defaults to today in the company time zone." })
  @IsOptional()
  @IsIsoDate()
  to?: string;

  @ApiPropertyOptional({ type: [String], format: "uuid" })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsUUID("4", { each: true })
  departmentIds?: string[];

  @ApiPropertyOptional({ type: [String], format: "uuid" })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsUUID("4", { each: true })
  employeeIds?: string[];

  @ApiPropertyOptional({ example: "sara", description: "Words matched against employee id and name. Every word must match." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(100)
  search?: string;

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

  @ApiPropertyOptional({ enum: UNMARKED_SORT_FIELDS, description: "Column to sort by. Defaults to employeeId, then date." })
  @IsOptional()
  @IsIn(UNMARKED_SORT_FIELDS)
  sortBy?: UnmarkedSortField;

  @ApiPropertyOptional({ enum: ATTENDANCE_SORT_DIRECTIONS, default: "asc" })
  @IsOptional()
  @IsIn(ATTENDANCE_SORT_DIRECTIONS)
  sortDir?: AttendanceSortDirection;
}

export class DashboardSummaryQueryDto {
  @ApiPropertyOptional({
    enum: DASHBOARD_PERIODS,
    default: "today",
    description: "today | this_week | last_week | this_month | last_month | this_year | custom",
  })
  @IsOptional()
  @IsIn(DASHBOARD_PERIODS)
  period: DashboardPeriod = "today";

  @ApiPropertyOptional({ example: "2026-11-01", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-11-30", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  to?: string;
}

export class DashboardCardEmployeesQueryDto {
  @ApiProperty({ enum: DASHBOARD_PERIODS, example: "today" })
  @IsIn(DASHBOARD_PERIODS)
  period!: DashboardPeriod;

  @ApiProperty({ enum: DASHBOARD_CARD_KEYS, example: "present" })
  @IsIn(DASHBOARD_CARD_KEYS)
  card!: DashboardCardKey;

  @ApiPropertyOptional({ example: "2026-11-01", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-11-30", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  to?: string;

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

  @ApiPropertyOptional({ enum: DASHBOARD_CARD_SORT_FIELDS, description: "Column to sort by. Omit to keep the card's default order." })
  @IsOptional()
  @IsIn(DASHBOARD_CARD_SORT_FIELDS)
  sortBy?: DashboardCardSortField;

  @ApiPropertyOptional({ enum: ATTENDANCE_SORT_DIRECTIONS, default: "asc" })
  @IsOptional()
  @IsIn(ATTENDANCE_SORT_DIRECTIONS)
  sortDir?: AttendanceSortDirection;
}

export class DashboardInsightsQueryDto {
  @ApiPropertyOptional({
    enum: DASHBOARD_INSIGHT_PERIODS,
    default: "this_week",
    description: "this_week | last_week | this_month | last_month | this_year | custom",
  })
  @IsOptional()
  @IsIn(DASHBOARD_INSIGHT_PERIODS)
  period: DashboardInsightPeriod = "this_week";

  @ApiPropertyOptional({ example: "2026-11-01", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-11-30", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  to?: string;
}

export class DashboardInsightEmployeesQueryDto {
  @ApiProperty({ enum: DASHBOARD_INSIGHT_PERIODS, example: "this_week" })
  @IsIn(DASHBOARD_INSIGHT_PERIODS)
  period!: DashboardInsightPeriod;

  @ApiProperty({ enum: DASHBOARD_INSIGHT_METRICS, example: "arrival" })
  @IsIn(DASHBOARD_INSIGHT_METRICS)
  metric!: DashboardInsightMetric;

  @ApiPropertyOptional({ example: "2026-11-01", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-11-30", description: "Required when period=custom." })
  @IsOptional()
  @IsIsoDate()
  to?: string;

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

  @ApiPropertyOptional({ enum: DASHBOARD_INSIGHT_SORT_FIELDS, description: "Column to sort by. Omit to keep median value, then employee id." })
  @IsOptional()
  @IsIn(DASHBOARD_INSIGHT_SORT_FIELDS)
  sortBy?: DashboardInsightSortField;

  @ApiPropertyOptional({ enum: ATTENDANCE_SORT_DIRECTIONS, default: "asc" })
  @IsOptional()
  @IsIn(ATTENDANCE_SORT_DIRECTIONS)
  sortDir?: AttendanceSortDirection;
}

export class AttendanceLogQueryDto {
  @ApiProperty({ example: "2026-12-01", description: "First day of the log range (YYYY-MM-DD)." })
  @IsIsoDate()
  from!: string;

  @ApiProperty({ example: "2026-12-15", description: "Last day of the log range (YYYY-MM-DD)." })
  @IsIsoDate()
  to!: string;

  @ApiPropertyOptional({ type: [String], format: "uuid", description: "Filter by department ids (repeat or comma-separated)." })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsUUID("4", { each: true })
  departmentIds?: string[];

  @ApiPropertyOptional({ type: [String], format: "uuid", description: "Filter by employee ids (repeat or comma-separated)." })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsUUID("4", { each: true })
  employeeIds?: string[];

  @ApiPropertyOptional({
    enum: ATTENDANCE_STATUSES,
    isArray: true,
    description: "Only rows marked with these statuses. Repeat or comma-separated.",
  })
  @IsOptional()
  @Transform(({ value }) => toStringList(value))
  @IsArray()
  @IsIn(ATTENDANCE_STATUSES, { each: true })
  statuses?: AttendanceStatus[];

  @ApiPropertyOptional({ example: "sara", description: "Matched against employee id and name." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(100)
  search?: string;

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

  @ApiPropertyOptional({ enum: ATTENDANCE_LOG_SORT_FIELDS, description: "Column to sort by. Defaults to date." })
  @IsOptional()
  @IsIn(ATTENDANCE_LOG_SORT_FIELDS)
  sortBy?: AttendanceLogSortField;

  @ApiPropertyOptional({ enum: ATTENDANCE_SORT_DIRECTIONS, default: "desc" })
  @IsOptional()
  @IsIn(ATTENDANCE_SORT_DIRECTIONS)
  sortDir?: AttendanceSortDirection;
}

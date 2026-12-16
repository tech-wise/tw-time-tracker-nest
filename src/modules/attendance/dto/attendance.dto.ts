// Purpose: Validate attendance request bodies and queries.
// Boundary: Shape checks only. Whether the employee exists and whether a range is allowed are decided in the service.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import { ATTENDANCE_STATUSES, AttendanceStatus } from "../types";
import { IsIsoDate } from "../../../common/iso-date.validator";

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);

export class MarkAttendanceDto {
  @ApiProperty({ enum: ATTENDANCE_STATUSES, example: "WORK_FROM_HOME", description: "GET /attendance/statuses lists each code with its label." })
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
    nullable: true,
    description: "Optional check-in (HH:MM, company time zone). With checkOutTime omitted, non-LEAVE defaults to office start 09:00; LEAVE stays null.",
  })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: "checkInTime must be HH:MM on a 24-hour clock" })
  checkInTime?: string | null;

  @ApiPropertyOptional({
    example: "18:00",
    nullable: true,
    description: "Optional check-out (HH:MM, company time zone). With checkInTime omitted, non-LEAVE defaults to office end 18:00; LEAVE stays null.",
  })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: "checkOutTime must be HH:MM on a 24-hour clock" })
  checkOutTime?: string | null;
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

  @ApiPropertyOptional({ format: "uuid", description: "Only employees in this department." })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ example: "sara", description: "Words matched against employee id, name, and email. Every word must match." })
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

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}

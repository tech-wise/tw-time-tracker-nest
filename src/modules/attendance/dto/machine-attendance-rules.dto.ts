import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsInt, IsOptional, IsString, Matches, Max, Min } from "class-validator";

const clock = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Accept HH:MM, H:MM, or HH:MM:SS from clients and normalize to HH:MM before validation. */
function normalizeClockField(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  const match = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const hours = Number(match[1]);
  if (hours > 23) {
    return trimmed;
  }
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

export class PatchMachineAttendanceRulesDto {
  @ApiPropertyOptional({ example: "09:30", description: "Dashboard late count: check-in after this time counts as late." })
  @IsOptional()
  @Transform(({ value }) => normalizeClockField(value))
  @IsString()
  @Matches(clock, { message: "lateAfter must be HH:MM on a 24-hour clock" })
  lateAfter?: string;

  @ApiPropertyOptional({ example: 3, description: "Completed day shorter than this (hours) is leave." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(24)
  halfDayMinHours?: number;

  @ApiPropertyOptional({ example: 6, description: "Completed day at least this long (hours) is a full day." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(24)
  fullDayMinHours?: number;

  @ApiPropertyOptional({ example: "11:00", description: "With no check-out yet, first check-in after this is provisionally half day." })
  @IsOptional()
  @Transform(({ value }) => normalizeClockField(value))
  @IsString()
  @Matches(clock, { message: "lateArrivalAfter must be HH:MM on a 24-hour clock" })
  lateArrivalAfter?: string;

  @ApiPropertyOptional({ example: "18:00", description: "Dashboard late departure: check-out after this time counts as late sitting." })
  @IsOptional()
  @Transform(({ value }) => normalizeClockField(value))
  @IsString()
  @Matches(clock, { message: "lateDepartureAfter must be HH:MM on a 24-hour clock" })
  lateDepartureAfter?: string;

  @ApiPropertyOptional({ example: 9, description: "Dashboard overtime: minutes above this many hours at site count as overtime." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(24)
  overtimeAfterHours?: number;

  @ApiPropertyOptional({ example: 2, description: "Last day of the following month when last month's attendance may still be edited." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  editDeadlineDay?: number;
}
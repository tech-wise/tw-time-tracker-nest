import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsInt, IsOptional, IsString, Matches, Max, Min } from "class-validator";

const clock = /^([01]\d|2[0-3]):([0-5]\d)$/;

export class PatchMachineAttendanceRulesDto {
  @ApiPropertyOptional({ example: "09:30", description: "Dashboard late count: check-in after this time counts as late." })
  @IsOptional()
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
  @IsString()
  @Matches(clock, { message: "lateArrivalAfter must be HH:MM on a 24-hour clock" })
  lateArrivalAfter?: string;

  @ApiPropertyOptional({ example: 2, description: "Last day of the following month when last month's attendance may still be edited." })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  editDeadlineDay?: number;
}
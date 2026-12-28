// Purpose: Validate the salary request bodies.
// Boundary: Shape checks only. Whether the employee exists, whether the start date fits the rate history, and whether the month is allowed are decided in the services.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsInt, IsOptional, IsString, Matches, Max, Min } from "class-validator";
import { IsIsoDate } from "../../../common/iso-date.validator";
import { DEFAULT_CURRENCY } from "../types";

// A JSON number is accepted and read as its decimal text, so 50000.5 means "50000.5". The amount is never held as a float.
const moneyText = ({ value }: { value: unknown }): unknown => (typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : value);
const upper = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim().toUpperCase() : value);

export class SetSalaryRateDto {
  @ApiProperty({ example: "150000.00", description: "Monthly salary as a decimal string: up to 10 whole digits and 2 decimals, greater than 0. A JSON number is also read as its decimal text." })
  @Transform(moneyText)
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/, { message: "amount must be a decimal with up to 10 whole digits and 2 decimals" })
  amount!: string;

  @ApiPropertyOptional({ example: DEFAULT_CURRENCY, description: `Three-letter ISO code. Defaults to the current rate's currency, or ${DEFAULT_CURRENCY} for a first rate.` })
  @IsOptional()
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: "currencyCode must be 3 letters" })
  currencyCode?: string;

  @ApiPropertyOptional({ example: "2026-12-01", description: "First day the amount applies. Defaults to today. Must be after the current rate's start date. A future date schedules the change." })
  @IsOptional()
  @IsIsoDate()
  effectiveFrom?: string;
}

export class CreatePayrollPeriodDto {
  @ApiProperty({ example: 2026, minimum: 2000, maximum: 2100 })
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @ApiProperty({ example: 11, minimum: 1, maximum: 12 })
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;
}

export class GenerateEmployeePayslipDto {
  @ApiProperty({ example: 2026, minimum: 2000, maximum: 2100 })
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @ApiProperty({ example: 11, minimum: 1, maximum: 12, description: "May be the current month. Perfect-attendance bonus is not added until the month has ended." })
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;
}

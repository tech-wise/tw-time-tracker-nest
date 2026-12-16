// Purpose: Validate the biometric device punch body.
// Boundary: Shape checks only. Whether the employee exists and which punch (in/out) it is are decided in the service.
import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEmail, IsISO8601, IsOptional, IsString, Matches, MaxLength, ValidateIf } from "class-validator";

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);
const upper = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim().toUpperCase() : value);

export class DevicePunchDto {
  @ApiPropertyOptional({ example: "TE2501010", description: "Business employee id. Provide this, email, or both (they must match the same person)." })
  @IsOptional()
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z0-9]{3,20}$/, { message: "employeeCode must be 3 to 20 letters or digits" })
  employeeCode?: string;

  @ApiPropertyOptional({ example: "sara.khan@tw.local", description: "Employee email. Provide this, employeeCode, or both (they must match the same person)." })
  @IsOptional()
  @Transform(trimmed)
  @ValidateIf((_, value) => value !== undefined && value !== null && value !== "")
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({
    example: "2026-12-16T09:05:00.000Z",
    description: "Punch instant as ISO-8601. Defaults to the server's now. The company day and cutoffs use APP_TIMEZONE.",
  })
  @IsOptional()
  @IsISO8601()
  punchedAt?: string;
}

// Purpose: Validate department request bodies.
// Boundary: Shape checks only. Uniqueness and delete rules live in the service and repository.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);
const trimmedUpper = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim().toUpperCase() : value);

export class CreateDepartmentDto {
  @ApiProperty({ example: "TE", description: "Stable short code. Upper-case letters and digits, up to 20." })
  @Transform(trimmedUpper)
  @IsString()
  @Matches(/^[A-Z0-9]{1,20}$/, { message: "code must be 1 to 20 letters or digits" })
  code!: string;

  @ApiProperty({ example: "Engineering" })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}

export class UpdateDepartmentDto {
  @ApiPropertyOptional({ example: "TE" })
  @IsOptional()
  @Transform(trimmedUpper)
  @IsString()
  @Matches(/^[A-Z0-9]{1,20}$/, { message: "code must be 1 to 20 letters or digits" })
  code?: string;

  @ApiPropertyOptional({ example: "Engineering" })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;
}

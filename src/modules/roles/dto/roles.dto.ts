// Purpose: Validate role and permission-assignment request bodies.
// Boundary: Shape checks only. Whether a permission exists and whether a change is safe are decided in the service.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value);
const trimmedUpper = ({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim().toUpperCase() : value);

const PERMISSION_SLUG = /^[a-z][a-z0-9_.]{1,99}$/;

export class CreateRoleDto {
  @ApiProperty({ example: "AUDITOR", description: "Stable identifier. Upper-case letters, digits, and underscores, starting with a letter. It cannot change later." })
  @Transform(trimmedUpper)
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,49}$/, { message: "slug must be 2 to 50 upper-case letters, digits, or underscores, starting with a letter" })
  slug!: string;

  @ApiProperty({ example: "Auditor" })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ example: "Read-only access for audits", nullable: true })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  description?: string | null;
}

export class UpdateRoleDto {
  @ApiPropertyOptional({ example: "Auditor" })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: "Read-only access for audits", nullable: true, description: "null clears the description." })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  description?: string | null;
}

export class ReplaceRolePermissionsDto {
  @ApiProperty({ type: [String], example: ["departments.read", "employees.read"], description: "The complete permission set for the role. An empty list removes every permission." })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique({ message: "permissions must not repeat a slug" })
  @IsString({ each: true, message: "permissions must contain only strings" })
  @Matches(PERMISSION_SLUG, { each: true, message: "permissions must contain only permission slugs such as employees.read" })
  permissions!: string[];
}

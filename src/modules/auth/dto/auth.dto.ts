// Purpose: Validate auth request bodies.
// Boundary: A new password is 12–128 characters and must include upper, lower, digit, and symbol. A reset also requires confirmPassword to equal password. Emails are trimmed and lowercased here.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength, Validate, ValidationArguments } from "class-validator";
import { ValidatorConstraint, ValidatorConstraintInterface } from "class-validator";

@ValidatorConstraint({ name: "strongPassword", async: false })
export class StrongPasswordConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === "string" && value.length >= 12 && value.length <= 128 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
  }

  defaultMessage(): string {
    return "password must be 12-128 characters and include upper, lower, digit, and symbol";
  }
}

@ValidatorConstraint({ name: "matchesPassword", async: false })
export class MatchesPasswordConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    if (typeof value !== "string") {
      return true;
    }
    const password = (args.object as { password?: unknown }).password;
    return value === password;
  }

  defaultMessage(): string {
    return "confirmPassword must match password";
  }
}

export class CreateSessionDto {
  @ApiProperty({ example: "faisal.nisar@tw.local" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class VerifyOneTimePasswordDto {
  @ApiProperty({ example: "K7M2QP" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9]{6}$/, { message: "code must be 6 letters or digits" })
  code!: string;

  @ApiPropertyOptional({
    example: true,
    default: false,
    description: "true upserts trust for this browser (tw_device_id) for the signed-in user and merges into the tw_device vault. Label comes from the User-Agent header.",
  })
  @IsOptional()
  @IsBoolean()
  trustDevice?: boolean;
}

export class CreatePasswordResetDto {
  @ApiProperty({ example: "faisal.nisar@tw.local" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;
}

export class VerifyPasswordResetDto {
  @ApiProperty({ example: "faisal.nisar@tw.local" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty({ example: "K7M2QP" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9]{6}$/, { message: "code must be 6 letters or digits" })
  code!: string;

  @ApiProperty({ example: "New-Pass-Word-1" })
  @IsString()
  @Validate(StrongPasswordConstraint)
  password!: string;

  @ApiProperty({ example: "New-Pass-Word-1" })
  @IsString()
  @Validate(MatchesPasswordConstraint)
  confirmPassword!: string;
}

export class ReplacePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty()
  @IsString()
  @Validate(StrongPasswordConstraint)
  password!: string;
}

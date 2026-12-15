// Purpose: Show auth success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { OneTimePasswordView, PendingSignIn, PermissionView, SessionUser, SessionView, TrustedDeviceView } from "../types";

export class PermissionResponse implements PermissionView {
  @ApiProperty({ example: "employee.read" })
  slug!: string;

  @ApiProperty({ example: "View employees" })
  description!: string;
}

export class RoleResponse {
  @ApiProperty({ example: "CEO" })
  slug!: string;

  @ApiProperty({ example: "Chief Executive Officer" })
  name!: string;
}

export class SessionUserResponse implements SessionUser {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "faisal.nisar@tw.local" })
  email!: string;

  @ApiProperty({ example: "Faisal" })
  firstName!: string;

  @ApiProperty({ example: "Nisar" })
  lastName!: string;

  @ApiProperty({ type: RoleResponse })
  role!: RoleResponse;

  @ApiProperty({ type: [PermissionResponse] })
  permissions!: PermissionResponse[];
}

export class SessionResponse implements SessionView {
  @ApiProperty()
  mustChangePassword!: boolean;

  @ApiProperty({ type: SessionUserResponse })
  user!: SessionUserResponse;
}

export class OneTimePasswordResponse implements OneTimePasswordView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "login", enum: ["login"] })
  purpose!: "login";

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}

export class PendingSignInResponse implements PendingSignIn {
  @ApiProperty({ type: OneTimePasswordResponse })
  oneTimePassword!: OneTimePasswordResponse;
}

export class MessageResponse {
  @ApiProperty({ example: "If an account exists for that email, a reset code has been sent." })
  message!: string;
}

export class TrustedDeviceResponse implements TrustedDeviceView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiPropertyOptional({ example: "Sara's laptop", nullable: true })
  label!: string | null;

  @ApiPropertyOptional({ nullable: true })
  userAgent!: string | null;

  @ApiPropertyOptional({ example: "127.0.0.1", nullable: true })
  ipAddress!: string | null;

  @ApiProperty({ format: "date-time" })
  trustedAt!: string;

  @ApiProperty({ format: "date-time" })
  lastSeenAt!: string;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}

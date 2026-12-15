// Purpose: Show role and permission success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty } from "@nestjs/swagger";
import { PermissionRecord, RoleDetail, RoleView } from "../types";

export class PermissionRecordResponse implements PermissionRecord {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "employees.read" })
  slug!: string;

  @ApiProperty({ example: "View employees" })
  description!: string;
}

export class RoleListItemResponse implements RoleView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "ADMINISTRATOR" })
  slug!: string;

  @ApiProperty({ example: "Administrator" })
  name!: string;

  @ApiProperty({ nullable: true, type: String, example: null })
  description!: string | null;

  @ApiProperty({ description: "System roles cannot be deleted." })
  isSystem!: boolean;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

export class RoleDetailResponse extends RoleListItemResponse implements RoleDetail {
  @ApiProperty({ type: [PermissionRecordResponse], description: "Ordered by slug." })
  permissions!: PermissionRecordResponse[];
}

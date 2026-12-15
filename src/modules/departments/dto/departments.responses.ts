// Purpose: Show department success bodies in OpenAPI.
// Boundary: Documentation only. The live JSON wraps these objects under data.
import { ApiProperty } from "@nestjs/swagger";
import { DepartmentView } from "../types";

export class DepartmentResponse implements DepartmentView {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "TE" })
  code!: string;

  @ApiProperty({ example: "Engineering" })
  name!: string;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

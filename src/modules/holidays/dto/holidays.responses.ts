import { ApiProperty } from "@nestjs/swagger";

export class HolidayResponse {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "2026-08-14" })
  date!: string;

  @ApiProperty({ example: "Independence Day" })
  name!: string;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}

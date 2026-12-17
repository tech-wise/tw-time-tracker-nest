import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { IsIsoDate } from "../../../common/iso-date.validator";

export class HolidayRangeQueryDto {
  @ApiPropertyOptional({ example: "2026-01-01" })
  @IsOptional()
  @IsIsoDate()
  from?: string;

  @ApiPropertyOptional({ example: "2026-12-31" })
  @IsOptional()
  @IsIsoDate()
  to?: string;
}

export class UpsertHolidayDto {
  @ApiProperty({ example: "2026-08-14" })
  @IsIsoDate()
  date!: string;

  @ApiProperty({ example: "Independence Day" })
  @Type(() => String)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

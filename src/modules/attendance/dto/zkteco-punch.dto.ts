// Purpose: Validate one ZKTeco punch sent by the office bridge.
// Boundary: Shape checks only. The serial allowlist, the date, and the employee number are checked in the service.
import { ApiProperty } from "@nestjs/swagger";
import { IsString, Matches, MaxLength, MinLength } from "class-validator";

export class ZktecoPunchDto {
  @ApiProperty({ example: "SIMULATED-K50", description: "Serial printed on the ZKTeco machine. Must be listed in ZKTECO_DEVICE_SERIALS." })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  @Matches(/^\S+$/)
  deviceSerial!: string;

  @ApiProperty({ example: "12", description: "User ID on the machine. It must be the employee's employeeNumber; anything else is reported as UNKNOWN_USER." })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  @Matches(/^\S+$/)
  deviceUserId!: string;

  @ApiProperty({ example: "2026-12-28 09:05:12", description: "Machine wall-clock time as YYYY-MM-DD HH:MM:SS, read in APP_TIMEZONE." })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, { message: "punchedAt must be YYYY-MM-DD HH:MM:SS" })
  punchedAt!: string;
}

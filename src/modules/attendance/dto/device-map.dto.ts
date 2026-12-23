// Purpose: Validate the body that maps a machine user number to an employee.
// Boundary: Shape only. Whether the employee exists is decided in the service.
import { ApiProperty } from "@nestjs/swagger";
import { IsString, IsUUID, Matches, MaxLength, MinLength } from "class-validator";

export class UpsertDeviceMapDto {
  @ApiProperty({ example: "SIMULATED-K50", description: "Serial printed on the ZKTeco machine." })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  @Matches(/^\S+$/)
  deviceSerial!: string;

  @ApiProperty({ example: "1001", description: "User number enrolled on the machine." })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  @Matches(/^\S+$/)
  deviceUserId!: string;

  @ApiProperty({ format: "uuid", description: "Internal employee id." })
  @IsUUID()
  employeeId!: string;
}

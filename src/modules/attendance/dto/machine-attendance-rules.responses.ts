import { ApiProperty } from "@nestjs/swagger";
import { MachineAttendanceRulesView } from "../types/machine-attendance-rules.types";

export class MachineAttendanceRulesResponse implements MachineAttendanceRulesView {
  @ApiProperty({ example: "09:30" })
  lateAfter!: string;

  @ApiProperty({ example: 3 })
  halfDayMinHours!: number;

  @ApiProperty({ example: 6 })
  fullDayMinHours!: number;

  @ApiProperty({ example: "11:00" })
  lateArrivalAfter!: string;

  @ApiProperty({ example: "18:00" })
  lateDepartureAfter!: string;

  @ApiProperty({ example: 9 })
  overtimeAfterHours!: number;

  @ApiProperty({ example: 2 })
  editDeadlineDay!: number;

  @ApiProperty({ format: "date-time" })
  updatedAt!: string;
}
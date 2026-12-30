import { Module } from "@nestjs/common";
import { MachineAttendanceRulesRepository } from "./repositories/machine-attendance-rules.repository";
import { PrismaMachineAttendanceRulesRepository } from "./repositories/prisma-machine-attendance-rules.repository";
import { MachineAttendanceRulesService } from "./services/machine-attendance-rules.service";

@Module({
  providers: [
    MachineAttendanceRulesService,
    { provide: MachineAttendanceRulesRepository, useClass: PrismaMachineAttendanceRulesRepository },
  ],
  exports: [MachineAttendanceRulesService],
})
export class MachineAttendanceRulesModule {}
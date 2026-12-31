import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { MACHINE_ATTENDANCE_RULES } from "../../../config/machine-attendance.rules";
import { PrismaService } from "../../../database/prisma.service";
import { MachineAttendanceRulesView, UpdateMachineAttendanceRulesCommand } from "../types/machine-attendance-rules.types";
import {
  MACHINE_ATTENDANCE_RULES_SINGLETON_ID,
  MachineAttendanceRulesRepository,
} from "./machine-attendance-rules.repository";

type RulesRow = {
  lateAfter: string;
  halfDayMinHours: number;
  fullDayMinHours: number;
  lateArrivalAfter: string;
  lateDepartureAfter: string;
  overtimeAfterHours: number;
  editDeadlineDay: number;
  updatedAt: Date;
};

function view(row: RulesRow): MachineAttendanceRulesView {
  return {
    lateAfter: row.lateAfter,
    halfDayMinHours: row.halfDayMinHours,
    fullDayMinHours: row.fullDayMinHours,
    lateArrivalAfter: row.lateArrivalAfter,
    lateDepartureAfter: row.lateDepartureAfter,
    overtimeAfterHours: row.overtimeAfterHours,
    editDeadlineDay: row.editDeadlineDay,
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaMachineAttendanceRulesRepository extends MachineAttendanceRulesRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async getSingleton(): Promise<MachineAttendanceRulesView | null> {
    const row = await this.prisma.machineAttendanceRules.findUnique({ where: { id: MACHINE_ATTENDANCE_RULES_SINGLETON_ID } });
    return row ? view(row) : null;
  }

  async updateSingleton(command: UpdateMachineAttendanceRulesCommand): Promise<MachineAttendanceRulesView> {
    const data: Prisma.MachineAttendanceRulesUpdateInput = {};
    if (command.lateAfter !== undefined) data.lateAfter = command.lateAfter;
    if (command.halfDayMinHours !== undefined) data.halfDayMinHours = command.halfDayMinHours;
    if (command.fullDayMinHours !== undefined) data.fullDayMinHours = command.fullDayMinHours;
    if (command.lateArrivalAfter !== undefined) data.lateArrivalAfter = command.lateArrivalAfter;
    if (command.lateDepartureAfter !== undefined) data.lateDepartureAfter = command.lateDepartureAfter;
    if (command.overtimeAfterHours !== undefined) data.overtimeAfterHours = command.overtimeAfterHours;
    if (command.editDeadlineDay !== undefined) data.editDeadlineDay = command.editDeadlineDay;
    const row = await this.prisma.machineAttendanceRules.upsert({
      where: { id: MACHINE_ATTENDANCE_RULES_SINGLETON_ID },
      create: {
        id: MACHINE_ATTENDANCE_RULES_SINGLETON_ID,
        lateAfter: command.lateAfter ?? MACHINE_ATTENDANCE_RULES.lateAfter,
        halfDayMinHours: command.halfDayMinHours ?? MACHINE_ATTENDANCE_RULES.halfDayMinHours,
        fullDayMinHours: command.fullDayMinHours ?? MACHINE_ATTENDANCE_RULES.fullDayMinHours,
        lateArrivalAfter: command.lateArrivalAfter ?? MACHINE_ATTENDANCE_RULES.lateArrivalAfter,
        lateDepartureAfter: command.lateDepartureAfter ?? MACHINE_ATTENDANCE_RULES.lateDepartureAfter,
        overtimeAfterHours: command.overtimeAfterHours ?? MACHINE_ATTENDANCE_RULES.overtimeAfterHours,
        repeatScanMinutes: MACHINE_ATTENDANCE_RULES.repeatScanMinutes,
        editDeadlineDay: command.editDeadlineDay ?? MACHINE_ATTENDANCE_RULES.editDeadlineDay,
      },
      update: data,
    });
    return view(row);
  }
}
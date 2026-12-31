import { MACHINE_ATTENDANCE_RULES } from "../../../config/machine-attendance.rules";
import { MachineAttendanceRulesRepository } from "../repositories/machine-attendance-rules.repository";
import { MachineAttendanceRulesView, UpdateMachineAttendanceRulesCommand } from "../types/machine-attendance-rules.types";
import { MachineAttendanceRulesService } from "./machine-attendance-rules.service";

export function defaultMachineRulesView(updatedAt = "2026-01-01T00:00:00.000Z"): MachineAttendanceRulesView {
  return {
    lateAfter: MACHINE_ATTENDANCE_RULES.lateAfter,
    halfDayMinHours: MACHINE_ATTENDANCE_RULES.halfDayMinHours,
    fullDayMinHours: MACHINE_ATTENDANCE_RULES.fullDayMinHours,
    lateArrivalAfter: MACHINE_ATTENDANCE_RULES.lateArrivalAfter,
    lateDepartureAfter: MACHINE_ATTENDANCE_RULES.lateDepartureAfter,
    overtimeAfterHours: MACHINE_ATTENDANCE_RULES.overtimeAfterHours,
    editDeadlineDay: MACHINE_ATTENDANCE_RULES.editDeadlineDay,
    updatedAt,
  };
}

export class InMemoryMachineAttendanceRulesRepository extends MachineAttendanceRulesRepository {
  constructor(private row: MachineAttendanceRulesView | null = defaultMachineRulesView()) {
    super();
  }

  async getSingleton(): Promise<MachineAttendanceRulesView | null> {
    return this.row;
  }

  async updateSingleton(command: UpdateMachineAttendanceRulesCommand): Promise<MachineAttendanceRulesView> {
    const base = this.row ?? defaultMachineRulesView();
    this.row = { ...base, ...command, updatedAt: "2026-12-30T12:00:00.000Z" };
    return this.row;
  }
}

export function machineRulesService(row: MachineAttendanceRulesView | null = defaultMachineRulesView()): MachineAttendanceRulesService {
  return new MachineAttendanceRulesService(new InMemoryMachineAttendanceRulesRepository(row));
}
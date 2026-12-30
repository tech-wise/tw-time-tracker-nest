import { UpdateMachineAttendanceRulesCommand, MachineAttendanceRulesView } from "../types/machine-attendance-rules.types";

export const MACHINE_ATTENDANCE_RULES_SINGLETON_ID = 1;

export abstract class MachineAttendanceRulesRepository {
  abstract getSingleton(): Promise<MachineAttendanceRulesView | null>;
  abstract updateSingleton(command: UpdateMachineAttendanceRulesCommand): Promise<MachineAttendanceRulesView>;
}
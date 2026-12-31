// Purpose: Load, cache, and update the singleton machine attendance rules row.
// Boundary: One in-memory snapshot per process, refreshed on startup and after PATCH. Falls back to MACHINE_ATTENDANCE_RULES when the row is missing.
import { Injectable, OnModuleInit } from "@nestjs/common";
import { parseClockTime } from "../../../config/attendance.config";
import { MACHINE_ATTENDANCE_RULES } from "../../../config/machine-attendance.rules";
import { InvalidInputError } from "../../../common/domain-errors";
import { MachineAttendanceRulesRepository } from "../repositories/machine-attendance-rules.repository";
import { MachineAttendanceRulesView, UpdateMachineAttendanceRulesCommand } from "../types/machine-attendance-rules.types";
import { DeviceAttendanceRules } from "./device-status";

const CLOCK_FIELDS = ["lateAfter", "lateArrivalAfter", "lateDepartureAfter"] as const;
const HOUR_FIELDS = ["halfDayMinHours", "fullDayMinHours", "overtimeAfterHours"] as const;

function defaultRules(): MachineAttendanceRulesView {
  const now = new Date(0).toISOString();
  return {
    lateAfter: MACHINE_ATTENDANCE_RULES.lateAfter,
    halfDayMinHours: MACHINE_ATTENDANCE_RULES.halfDayMinHours,
    fullDayMinHours: MACHINE_ATTENDANCE_RULES.fullDayMinHours,
    lateArrivalAfter: MACHINE_ATTENDANCE_RULES.lateArrivalAfter,
    lateDepartureAfter: MACHINE_ATTENDANCE_RULES.lateDepartureAfter,
    overtimeAfterHours: MACHINE_ATTENDANCE_RULES.overtimeAfterHours,
    editDeadlineDay: MACHINE_ATTENDANCE_RULES.editDeadlineDay,
    updatedAt: now,
  };
}

function mergeRules(base: MachineAttendanceRulesView, patch: UpdateMachineAttendanceRulesCommand): MachineAttendanceRulesView {
  return { ...base, ...patch, updatedAt: base.updatedAt };
}

@Injectable()
export class MachineAttendanceRulesService implements OnModuleInit {
  private cached: MachineAttendanceRulesView = defaultRules();

  constructor(private readonly repository: MachineAttendanceRulesRepository) {}

  async onModuleInit(): Promise<void> {
    await this.reload();
  }

  async reload(): Promise<void> {
    const row = await this.repository.getSingleton();
    if (row) {
      this.cached = row;
    }
  }

  get(): MachineAttendanceRulesView {
    return this.cached;
  }

  deviceRules(): DeviceAttendanceRules {
    const rules = this.cached;
    return {
      halfDayMinHours: rules.halfDayMinHours,
      fullDayMinHours: rules.fullDayMinHours,
      lateArrivalAfter: rules.lateArrivalAfter,
    };
  }

  lateAfterMinutes(): number {
    return parseClockTime("machineAttendanceRules.lateAfter", this.cached.lateAfter);
  }

  lateDepartureAfterMinutes(): number {
    return parseClockTime("machineAttendanceRules.lateDepartureAfter", this.cached.lateDepartureAfter);
  }

  overtimeThresholdMinutes(): number {
    return this.cached.overtimeAfterHours * 60;
  }

  async update(command: UpdateMachineAttendanceRulesCommand): Promise<MachineAttendanceRulesView> {
    const next = mergeRules(this.cached, command);
    this.assertValid(next);
    const updated = await this.repository.updateSingleton(command);
    this.cached = updated;
    return updated;
  }

  private assertValid(rules: MachineAttendanceRulesView): void {
    const errors: Array<{ field: string; message: string }> = [];
    for (const field of CLOCK_FIELDS) {
      try {
        parseClockTime(`machineAttendanceRules.${field}`, rules[field]);
      } catch {
        errors.push({ field, message: "Time must be HH:MM on a 24-hour clock." });
      }
    }
    for (const field of HOUR_FIELDS) {
      if (!Number.isInteger(rules[field]) || rules[field] < 0 || rules[field] > 24) {
        errors.push({ field, message: "Hours must be a whole number from 0 to 24." });
      }
    }
    if (rules.halfDayMinHours >= rules.fullDayMinHours) {
      errors.push({ field: "fullDayMinHours", message: "Full-day minimum must be greater than half-day minimum." });
    }
    if (!Number.isInteger(rules.editDeadlineDay) || rules.editDeadlineDay < 1 || rules.editDeadlineDay > 28) {
      errors.push({ field: "editDeadlineDay", message: "Edit deadline day must be from 1 to 28." });
    }
    if (errors.length > 0) {
      throw new InvalidInputError(errors);
    }
  }
}
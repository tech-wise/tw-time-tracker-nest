// Purpose: Load attendance runtime settings: company time zone and webhook secret from the environment, cutoffs and ranges from attendance.rules.
// Boundary: An unknown zone or a missing webhook secret stops the process. Business cutoffs are not read from .env.
import { registerAs } from "@nestjs/config";
import { ATTENDANCE_RULES } from "./attendance.rules";
import { MACHINE_ATTENDANCE_RULES } from "./machine-attendance.rules";

export const DEFAULT_TIME_ZONE = "Asia/Karachi";

// Returns the zone name, or throws when the runtime does not know it.
export function readTimeZone(): string {
  const timeZone = process.env.APP_TIMEZONE?.trim() || DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone });
  } catch {
    throw new Error(`APP_TIMEZONE must be an IANA time zone such as ${DEFAULT_TIME_ZONE}`);
  }
  return timeZone;
}

// Parses "HH:MM" into minutes from midnight (0..1439).
export function parseClockTime(label: string, value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    throw new Error(`${label} must be HH:MM on a 24-hour clock`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function requiredSecret(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 32) {
    throw new Error(`${name} must be at least 32 characters`);
  }
  return value;
}

// Comma-separated ZKTeco serials. An empty value accepts no machine.
export function readZktecoSerials(raw = process.env.ZKTECO_DEVICE_SERIALS): string[] {
  return (raw ?? "")
    .split(",")
    .map((serial) => serial.trim())
    .filter(Boolean);
}

// Stops startup when a machine attendance cutoff is not a valid HH:MM time.
function checkMachineAttendanceRules(): void {
  parseClockTime("MACHINE_ATTENDANCE_RULES.lateArrivalAfter", MACHINE_ATTENDANCE_RULES.lateArrivalAfter);
  parseClockTime("MACHINE_ATTENDANCE_RULES.earlyLeaveUntil", MACHINE_ATTENDANCE_RULES.earlyLeaveUntil);
}

export const attendanceConfig = registerAs("attendance", () => {
  checkMachineAttendanceRules();
  return {
    timeZone: readTimeZone(),
    officeStartMinutes: parseClockTime("ATTENDANCE_RULES.officeStart", ATTENDANCE_RULES.officeStart),
    officeEndMinutes: parseClockTime("ATTENDANCE_RULES.officeEnd", ATTENDANCE_RULES.officeEnd),
    lateAfterMinutes: parseClockTime("MACHINE_ATTENDANCE_RULES.lateAfter", MACHINE_ATTENDANCE_RULES.lateAfter),
    defaultRangeDays: ATTENDANCE_RULES.defaultRangeDays,
    maxRangeDays: ATTENDANCE_RULES.maxRangeDays,
    deviceWebhookSecret: requiredSecret("DEVICE_WEBHOOK_SECRET"),
    zktecoSerials: readZktecoSerials(),
  };
});

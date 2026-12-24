// Purpose: Shared pay-input builders for payroll calculator specs.
// Boundary: Pure helpers. No database and no HTTP.
import { eachDay, isWeekend } from "../../../common/calendar";
import { AttendanceStatus } from "../../attendance/types";
import { PayInput } from "../types";
import { DEFAULT_PAY_POLICY } from "./payroll-calculator";

export const WEEKDAYS = eachDay("2026-11-01", "2026-11-30").filter((day) => !isWeekend(day));

export function marksFor(days: string[], status: AttendanceStatus): Map<string, AttendanceStatus> {
  return new Map(days.map((day) => [day, status]));
}

export function input(overrides: Partial<PayInput>): PayInput {
  return {
    year: 2026,
    month: 11,
    baseCents: 2_100_000,
    employedFrom: "2025-01-01",
    employedUntil: null,
    marks: marksFor(WEEKDAYS, "FULL_ONSITE"),
    today: "2026-12-15",
    policy: DEFAULT_PAY_POLICY,
    ...overrides,
  };
}

// Purpose: Grace window for catching up unmarked weekdays after month end.
// Boundary: Pure date rules. A day in December stays editable through 2 January; from 3 January that December day is locked.
import { addMonths, monthRange } from "../../../common/calendar";
import { ATTENDANCE_RULES } from "../../../config/attendance.rules";

// Last calendar day (inclusive) when a mark for `date` may still be created or changed manually.
export function unmarkedEditDeadline(date: string, graceDay = ATTENDANCE_RULES.unmarkedEditGraceDay): string {
  const nextMonth = addMonths(`${date.slice(0, 8)}01`, 1);
  const [year, month] = nextMonth.split("-").map(Number);
  const padded = String(graceDay).padStart(2, "0");
  return `${year}-${String(month).padStart(2, "0")}-${padded}`;
}

export function isPastUnmarkedEditDeadline(date: string, today: string, graceDay = ATTENDANCE_RULES.unmarkedEditGraceDay): boolean {
  return today > unmarkedEditDeadline(date, graceDay);
}

// Default unmarked board range: current month start..today, or previous month start..today while still inside the grace days of the new month.
export function defaultUnmarkedRange(today: string, graceDay = ATTENDANCE_RULES.unmarkedEditGraceDay): { from: string; to: string } {
  const dayOfMonth = Number(today.slice(8, 10));
  if (dayOfMonth <= graceDay) {
    const previous = addMonths(`${today.slice(0, 8)}01`, -1);
    const [year, month] = previous.split("-").map(Number);
    return { from: monthRange(year!, month!).first, to: today };
  }
  const [year, month] = today.split("-").map(Number);
  return { from: monthRange(year!, month!).first, to: today };
}

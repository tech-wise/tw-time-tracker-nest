// Purpose: Convert ZKTeco machine times and detect repeated punches.
// Boundary: Does not look up employees or write attendance. Times are the machine wall clock in the company time zone.
import { instantInZone, isRealDate } from "../../../common/calendar";

// Turns one machine-local date and HH:MM:SS into the matching UTC instant.
export function instantAtLocalDateTime(date: string, time: string, timeZone: string): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/.exec(time);
  if (!match || !isRealDate(date)) {
    return null;
  }
  const minute = instantInZone(date, `${match[1]}:${match[2]}`, timeZone);
  return new Date(minute.getTime() + Number(match[3]) * 1000);
}

// True when two instants fall in the same second. Machine retries repeat the stored punch time.
export function sameSecond(left: string | Date | null, right: Date): boolean {
  if (!left) {
    return false;
  }
  const leftMs = left instanceof Date ? left.getTime() : Date.parse(left);
  if (!Number.isFinite(leftMs)) {
    return false;
  }
  return Math.floor(leftMs / 1000) === Math.floor(right.getTime() / 1000);
}

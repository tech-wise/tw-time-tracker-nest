// Purpose: Do calendar-date arithmetic on plain YYYY-MM-DD strings, and read today's date in the company time zone.
// Boundary: Dates carry no time and no zone. Nothing here reads the environment or the database.
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// Parses a YYYY-MM-DD string as midnight UTC.
function parse(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

// True for a real calendar date such as 2026-02-28, false for 2026-02-30 or free text.
export function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = parse(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Today's date as the wall clock shows it in the given IANA time zone.
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(date: string, days: number): string {
  return new Date(parse(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

// Moves by calendar months and clamps to the last day of a shorter month (31 March minus one month is 28 February).
export function addMonths(date: string, months: number): string {
  const start = parse(date);
  const target = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

// Whole days from `from` to `to`. Negative when `to` is earlier.
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / DAY_MS);
}

// Every date from `from` to `to`, both included.
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

// The first and last day of a month, as YYYY-MM-DD. `month` runs 1 to 12.
export function monthRange(year: number, month: number): { first: string; last: string } {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  return { first: first.toISOString().slice(0, 10), last: last.toISOString().slice(0, 10) };
}

export function isWeekend(date: string): boolean {
  const weekday = parse(date).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** True when `date` is in the holiday set (YYYY-MM-DD strings). */
export function isHoliday(date: string, holidays: ReadonlySet<string>): boolean {
  return holidays.has(date);
}

/** Weekend or company holiday — not an expected attendance day. */
export function isNonWorkingDay(date: string, holidays: ReadonlySet<string> = new Set()): boolean {
  return isWeekend(date) || isHoliday(date, holidays);
}

/** Mon–Fri dates in range that are not company holidays. */
export function eachExpectedWorkingDay(from: string, to: string, holidays: ReadonlySet<string> = new Set()): string[] {
  return eachDay(from, to).filter((day) => !isNonWorkingDay(day, holidays));
}

/** Monday = 0 … Sunday = 6 for a YYYY-MM-DD calendar date (UTC date parts). */
export function mondayOffset(date: string): number {
  return (parse(date).getUTCDay() + 6) % 7;
}

/** Inclusive Mon–Sun week containing `date`. */
export function weekRangeContaining(date: string): { from: string; to: string } {
  const from = addDays(date, -mondayOffset(date));
  return { from, to: addDays(from, 6) };
}

// The value Prisma stores in a DATE column.
export function toDbDate(date: string): Date {
  return parse(date);
}

export function fromDbDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

// Absolute instant for a wall-clock HH:MM on a YYYY-MM-DD date in an IANA time zone.
export function instantInZone(date: string, time: string, timeZone: string): Date {
  const [hour, minute] = time.split(":").map(Number);
  const wanted = hour * 60 + minute;
  let instant = new Date(`${date}T${time}:00.000Z`);
  for (let pass = 0; pass < 2; pass += 1) {
    const shown = minutesInZone(instant, timeZone);
    if (shown === wanted) return instant;
    instant = new Date(instant.getTime() + (wanted - shown) * 60 * 1000);
  }
  return instant;
}

// Wall-clock minutes from midnight (0..1439) for `instant` as shown in the given IANA time zone.
export function minutesInZone(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return hour * 60 + minute;
}

// The UTC instant when the company wall clock shows `date` at `hhmm` (HH:MM) in `timeZone`.
export function instantAtLocalTime(date: string, hhmm: string, timeZone: string): Date {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match || !isRealDate(date)) {
    throw new Error(`date must be YYYY-MM-DD and time HH:MM (got ${date} ${hhmm})`);
  }
  const wantedMinutes = Number(match[1]) * 60 + Number(match[2]);
  let instant = new Date(`${date}T${match[1]}:${match[2]}:00.000Z`);
  for (let step = 0; step < 5; step += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
    const value = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? "00";
    const actualDate = `${value("year")}-${value("month")}-${value("day")}`;
    const actualMinutes = Number(value("hour")) * 60 + Number(value("minute"));
    const deltaMinutes = wantedMinutes - actualMinutes + daysBetween(actualDate, date) * 24 * 60;
    const deltaSeconds = Number(value("second"));
    if (deltaMinutes === 0 && deltaSeconds === 0) {
      return instant;
    }
    instant = new Date(instant.getTime() + deltaMinutes * 60_000 - deltaSeconds * 1000);
  }
  return instant;
}

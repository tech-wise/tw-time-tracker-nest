// Purpose: Read the company time zone from the environment once at startup.
// Boundary: An unknown zone stops the process. "Today" for attendance is the date in this zone.
import { registerAs } from "@nestjs/config";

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

export const attendanceConfig = registerAs("attendance", () => ({
  timeZone: readTimeZone(),
}));

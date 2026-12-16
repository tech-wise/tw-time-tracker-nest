// Purpose: Insert dummy attendance for each seeded employee from two months ago through today, so the attendance routes have data to test.
// Boundary: Weekdays only, plus today even on a weekend. Matches on employee and date and skips days that exist, so a second run adds only missing days. A mark removed in development comes back on the next seed. Marks are attributed to the seeded administrator. Non-LEAVE rows get office check-in/out (09:00–18:00, or 09:00–13:00 for half day).
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { addMonths, eachDay, instantAtLocalTime, isWeekend, toDbDate, todayIn } from "../../src/common/calendar";
import { ATTENDANCE_RULES } from "../../src/config/attendance.rules";
import { readTimeZone } from "../../src/config/attendance.config";
import { accounts } from "./users.seeder";

type DummyStatus = "PRESENT" | "WORK_FROM_HOME" | "LEAVE" | "HALF_DAY" | "HALF_DAY_WORK_FROM_HOME" | "HALF_DAY_ON_SITE";

const MARKER_EMAIL = "admin@tw.local";
const LEAVE_NOTES = ["Planned leave", "Sick leave", "Family event"];
const HALF_DAY_STATUSES: ReadonlySet<DummyStatus> = new Set(["HALF_DAY", "HALF_DAY_WORK_FROM_HOME", "HALF_DAY_ON_SITE"]);

// A stable number from 0 to 99 for an employee and date, so every run picks the same status.
function bucket(employeeId: string, date: string): number {
  return createHash("sha256").update(`${employeeId}:${date}`).digest().readUInt16BE(0) % 100;
}

// About 68% present, 12% work from home, 5% leave, 4% half day, 5% half day work from home, 6% half day on site.
function statusFor(roll: number): DummyStatus {
  if (roll < 68) return "PRESENT";
  if (roll < 80) return "WORK_FROM_HOME";
  if (roll < 85) return "LEAVE";
  if (roll < 89) return "HALF_DAY";
  if (roll < 94) return "HALF_DAY_WORK_FROM_HOME";
  return "HALF_DAY_ON_SITE";
}

function punchTimes(status: DummyStatus, day: string, timeZone: string): { checkInAt: Date | null; checkOutAt: Date | null } {
  if (status === "LEAVE") {
    return { checkInAt: null, checkOutAt: null };
  }
  const checkOut = HALF_DAY_STATUSES.has(status) ? "13:00" : ATTENDANCE_RULES.officeEnd;
  return {
    checkInAt: instantAtLocalTime(day, ATTENDANCE_RULES.officeStart, timeZone),
    checkOutAt: instantAtLocalTime(day, checkOut, timeZone),
  };
}

export async function seedAttendance(prisma: PrismaClient): Promise<void> {
  const marker = await prisma.user.findUnique({ where: { email: MARKER_EMAIL } });
  const employees = await prisma.employee.findMany({ where: { employeeId: { in: accounts.map((account) => account.employeeId) } } });
  if (!marker || employees.length === 0) {
    throw new Error("Seed users before attendance");
  }

  const timeZone = readTimeZone();
  const today = todayIn(timeZone);
  const days = eachDay(addMonths(today, -2), today).filter((day) => day === today || !isWeekend(day));
  const rows = employees.flatMap((employee) =>
    days.map((day) => {
      const roll = bucket(employee.employeeId, day);
      const status = statusFor(roll);
      const times = punchTimes(status, day, timeZone);
      return {
        employeeId: employee.id,
        date: toDbDate(day),
        status,
        source: "MANUAL" as const,
        note: status === "LEAVE" ? LEAVE_NOTES[roll % LEAVE_NOTES.length]! : null,
        markedById: marker.id,
        checkInAt: times.checkInAt,
        checkOutAt: times.checkOutAt,
      };
    }),
  );

  const result = await prisma.attendanceRecord.createMany({ data: rows, skipDuplicates: true });
  console.log(`inserted ${result.count} attendance records`);
}

// Purpose: Insert dummy attendance for each seeded employee from two months ago through today.
// Boundary: Weekdays only, plus today even on a weekend. skipDuplicates. Non-LEAVE rows get office check-in/out.
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { addMonths, eachDay, instantAtLocalTime, isWeekend, toDbDate, todayIn } from "../../src/common/calendar";
import { ATTENDANCE_RULES } from "../../src/config/attendance.rules";
import { readTimeZone } from "../../src/config/attendance.config";
import { accounts } from "./users.seeder";

type DummyStatus = "FULL_ONSITE" | "FULL_WFH" | "LEAVE" | "HALF_ONSITE" | "HALF_WFH" | "HALF_ONSITE_HALF_WFH";

const MARKER_EMAIL = "admin@technologywisdom.com";
const LEAVE_NOTES = ["Planned leave", "Sick leave", "Family event"];
const HALF_DAY_STATUSES: ReadonlySet<DummyStatus> = new Set(["HALF_ONSITE", "HALF_WFH"]);

function bucket(employeeId: string, date: string): number {
  return createHash("sha256").update(`${employeeId}:${date}`).digest().readUInt16BE(0) % 100;
}

function statusFor(roll: number): DummyStatus {
  if (roll < 60) return "FULL_ONSITE";
  if (roll < 72) return "FULL_WFH";
  if (roll < 80) return "LEAVE";
  if (roll < 88) return "HALF_ONSITE";
  if (roll < 94) return "HALF_WFH";
  return "HALF_ONSITE_HALF_WFH";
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
  const employees = await prisma.employee.findMany({
    where: {
      employeeId: { in: accounts.map((account) => account.employeeId) },
      NOT: { user: { is: { role: { slug: "CEO" } } } },
    },
  });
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

  let inserted = 0;
  let updated = 0;
  for (const row of rows) {
    const existing = await prisma.attendanceRecord.findUnique({
      where: { employeeId_date: { employeeId: row.employeeId, date: row.date } },
      select: { checkInAt: true },
    });
    if (!existing) {
      await prisma.attendanceRecord.create({ data: row });
      inserted += 1;
      continue;
    }
    // Older seeds created status-only rows; fill office times when still missing (leave stays null).
    if (!existing.checkInAt && row.checkInAt) {
      await prisma.attendanceRecord.update({
        where: { employeeId_date: { employeeId: row.employeeId, date: row.date } },
        data: { checkInAt: row.checkInAt, checkOutAt: row.checkOutAt },
      });
      updated += 1;
    }
  }
  console.log(`attendance seed: inserted ${inserted}, backfilled times on ${updated}`);
}

// Purpose: Insert dummy attendance for each active non-CEO employee from two months ago through today.
// Boundary: Weekdays only, plus today even on a weekend. skipDuplicates. Non-LEAVE rows get office check-in/out.
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { addMonths, eachDay, fromDbDate, instantAtLocalTime, isWeekend, toDbDate, todayIn } from "../../src/common/calendar";
import { ATTENDANCE_RULES } from "../../src/config/attendance.rules";
import { readTimeZone } from "../../src/config/attendance.config";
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

function punchTimes(
  status: DummyStatus,
  day: string,
  timeZone: string,
  roll: number,
): { checkInAt: Date | null; checkOutAt: Date | null } {
  if (status === "LEAVE") {
    return { checkInAt: null, checkOutAt: null };
  }
  if (HALF_DAY_STATUSES.has(status)) {
    return {
      checkInAt: instantAtLocalTime(day, ATTENDANCE_RULES.officeStart, timeZone),
      checkOutAt: instantAtLocalTime(day, "13:00", timeZone),
    };
  }
  // Dummy full days cover overtime (labour over 9h) and late sitting (out after 18:00) as separate cases.
  if (roll % 9 === 0) {
    // 10.5h on site: overtime and late sitting.
    return {
      checkInAt: instantAtLocalTime(day, ATTENDANCE_RULES.officeStart, timeZone),
      checkOutAt: instantAtLocalTime(day, "19:30", timeZone),
    };
  }
  if (roll % 11 === 0) {
    // 9h 45m, leaves at 18:00: overtime only.
    return {
      checkInAt: instantAtLocalTime(day, "08:15", timeZone),
      checkOutAt: instantAtLocalTime(day, ATTENDANCE_RULES.officeEnd, timeZone),
    };
  }
  if (roll % 7 === 0) {
    // Arrives late and leaves late, still 9h: late sitting, not overtime.
    return {
      checkInAt: instantAtLocalTime(day, "10:15", timeZone),
      checkOutAt: instantAtLocalTime(day, "19:15", timeZone),
    };
  }
  return {
    checkInAt: instantAtLocalTime(day, ATTENDANCE_RULES.officeStart, timeZone),
    checkOutAt: instantAtLocalTime(day, ATTENDANCE_RULES.officeEnd, timeZone),
  };
}

export async function seedAttendance(prisma: PrismaClient): Promise<void> {
  const marker = await prisma.user.findUnique({ where: { email: MARKER_EMAIL } });
  const employees = await prisma.employee.findMany({
    where: {
      employmentStatus: { notIn: ["TERMINATED", "RESIGNED"] },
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
      const times = punchTimes(status, day, timeZone, roll);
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
      select: { checkInAt: true, checkOutAt: true, source: true, status: true },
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
      continue;
    }
    // Refresh dummy MANUAL punches that still sit on the old exact office window, so overtime can appear.
    const day = fromDbDate(row.date);
    const officeStart = instantAtLocalTime(day, ATTENDANCE_RULES.officeStart, timeZone);
    const officeEnd = instantAtLocalTime(day, ATTENDANCE_RULES.officeEnd, timeZone);
    const halfEnd = instantAtLocalTime(day, "13:00", timeZone);
    const stillDefaultWindow =
      existing.source === "MANUAL" &&
      existing.checkInAt?.getTime() === officeStart.getTime() &&
      (existing.checkOutAt?.getTime() === officeEnd.getTime() || existing.checkOutAt?.getTime() === halfEnd.getTime());
    if (
      stillDefaultWindow &&
      row.checkInAt &&
      (existing.checkInAt?.getTime() !== row.checkInAt.getTime() || existing.checkOutAt?.getTime() !== row.checkOutAt?.getTime())
    ) {
      await prisma.attendanceRecord.update({
        where: { employeeId_date: { employeeId: row.employeeId, date: row.date } },
        data: { checkInAt: row.checkInAt, checkOutAt: row.checkOutAt },
      });
      updated += 1;
    }
  }
  console.log(`attendance seed: inserted ${inserted}, backfilled times on ${updated}`);
}

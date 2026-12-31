// Purpose: Insert the default machine attendance rules row when missing.
// Boundary: Values match src/config/machine-attendance.rules.ts. A second run does not update an existing row.
import { PrismaClient } from "@prisma/client";
import { MACHINE_ATTENDANCE_RULES } from "../../src/config/machine-attendance.rules";

const SINGLETON_ID = 1;

export async function seedMachineAttendanceRules(prisma: PrismaClient): Promise<void> {
  const existing = await prisma.machineAttendanceRules.findUnique({ where: { id: SINGLETON_ID } });
  if (existing) {
    return;
  }
  await prisma.machineAttendanceRules.create({
    data: {
      id: SINGLETON_ID,
      lateAfter: MACHINE_ATTENDANCE_RULES.lateAfter,
      halfDayMinHours: MACHINE_ATTENDANCE_RULES.halfDayMinHours,
      fullDayMinHours: MACHINE_ATTENDANCE_RULES.fullDayMinHours,
      lateArrivalAfter: MACHINE_ATTENDANCE_RULES.lateArrivalAfter,
      lateDepartureAfter: MACHINE_ATTENDANCE_RULES.lateDepartureAfter,
      overtimeAfterHours: MACHINE_ATTENDANCE_RULES.overtimeAfterHours,
      repeatScanMinutes: MACHINE_ATTENDANCE_RULES.repeatScanMinutes,
      editDeadlineDay: MACHINE_ATTENDANCE_RULES.editDeadlineDay,
    },
  });
  console.log("inserted machine attendance rules");
}
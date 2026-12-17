// Purpose: Insert a few sample company holidays for the current year when missing.
// Boundary: Matches on date. Does not update names of existing rows.
import { PrismaClient } from "@prisma/client";
import { toDbDate, todayIn } from "../../src/common/calendar";

export async function seedHolidays(prisma: PrismaClient): Promise<void> {
  const year = todayIn("Asia/Karachi").slice(0, 4);
  const samples: Array<{ date: string; name: string }> = [
    { date: `${year}-02-05`, name: "Kashmir Day" },
    { date: `${year}-03-23`, name: "Pakistan Day" },
    { date: `${year}-08-14`, name: "Independence Day" },
    { date: `${year}-12-25`, name: "Quaid-e-Azam Day / Christmas" },
  ];
  for (const holiday of samples) {
    const existing = await prisma.companyHoliday.findUnique({ where: { date: toDbDate(holiday.date) } });
    if (existing) continue;
    await prisma.companyHoliday.create({
      data: { date: toDbDate(holiday.date), name: holiday.name },
    });
    console.log(`inserted holiday ${holiday.date} ${holiday.name}`);
  }
}

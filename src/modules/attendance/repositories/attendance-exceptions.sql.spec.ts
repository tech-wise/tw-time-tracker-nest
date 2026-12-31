// Purpose: Cover how ATTENDANCE_WITHOUT_TIMES changes the unmarked list and the dashboard counts.
// Boundary: The first test reads the generated SQL only. The rest need ATTENDANCE_TEST_DATABASE_URL (a migrated database), are skipped without it, and roll back every row.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { toDbDate } from "../../../common/calendar";
import { PrismaService } from "../../../database/prisma.service";
import { PrismaAttendanceBoard } from "./prisma-attendance-board";
import { PrismaAttendanceDashboard } from "./prisma-attendance-dashboard";

const expectedDays = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
const period = {
  from: "2026-12-07",
  to: "2026-12-13",
  expectedDays,
  holidayDays: [],
  timeZone: "Asia/Karachi",
  lateAfterMinutes: 9 * 60 + 15,
  lateDepartureAfterMinutes: 18 * 60,
  overtimeThresholdMinutes: 9 * 60,
};
const allRows = { page: 1, pageSize: 1000 };

describe("exception filter in the unmarked queries", () => {
  it("is part of the unmarked list, the dashboard totals, and the unmarked card", async () => {
    const statements: string[] = [];
    const prisma = {
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        statements.push(Prisma.sql(strings, ...(values as Prisma.Sql[])).sql);
        return [];
      },
    } as unknown as PrismaService;
    const filters = (sql: string) => sql.match(/NOT EXISTS \(\s*SELECT 1\s+FROM employee_exceptions/g)?.length ?? 0;

    await new PrismaAttendanceBoard(prisma).listUnmarkedEmployees({ ...period, ...allRows });
    assert.equal(filters(statements[0]), 1);
    await new PrismaAttendanceDashboard(prisma).aggregateDashboardPeriod(period);
    assert.equal(filters(statements[1]), 2);
    await new PrismaAttendanceDashboard(prisma).listDashboardCardRows({ card: "unknown", ...period, ...allRows });
    assert.deepEqual(statements.slice(2).map(filters), [1, 1]);
  });
});

const databaseUrl = process.env.ATTENDANCE_TEST_DATABASE_URL;

describe("exception figures in PostgreSQL", { skip: databaseUrl ? false : "ATTENDANCE_TEST_DATABASE_URL is not set" }, () => {
  if (!databaseUrl) return;
  process.env.DATABASE_URL = databaseUrl;
  const prisma = new PrismaService();
  after(() => prisma.onModuleDestroy());

  type Tx = Prisma.TransactionClient;
  type Covered = { startsOn: string; endsOn: string | null; type?: string };
  type Mark = { date: string; status: string; checkInAt?: string; checkOutAt?: string };

  // Adds two employees, "covered" and "other". Every row is rolled back, also when the test fails.
  async function withEmployees(run: (tx: Tx, ids: { covered: string; other: string }) => Promise<void>): Promise<void> {
    const rollback = new Error("rollback");
    const transaction = prisma.$transaction(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      const department = await tx.department.create({ data: { code: `T-${tag}`, name: `Test ${tag}` } });
      const add = async (name: string, employeeNumber: number) =>
        (
          await tx.employee.create({
            data: {
              departmentId: department.id,
              employeeId: `T-${name}-${tag}`,
              employeeNumber,
              firstName: name,
              lastName: "Test",
              email: `${name}-${tag}@test.local`,
              designation: "Tester",
              joiningDate: toDbDate("2026-01-01"),
              employmentStatus: "PERMANENT",
            },
          })
        ).id;
      await run(tx, { covered: await add("covered", 2_000_000_001), other: await add("other", 2_000_000_002) });
      throw rollback;
    });
    await assert.rejects(transaction, (error) => {
      if (error !== rollback) throw error;
      return true;
    });
  }

  const cover = (tx: Tx, employeeId: string, { startsOn, endsOn, type = "ATTENDANCE_WITHOUT_TIMES" }: Covered) =>
    tx.employeeException.create({ data: { employeeId, type, startsOn: toDbDate(startsOn), endsOn: endsOn ? toDbDate(endsOn) : null } });
  const mark = (tx: Tx, employeeId: string, { date, ...data }: Mark) =>
    tx.attendanceRecord.create({ data: { employeeId, date: toDbDate(date), ...data } });

  async function figures(tx: Tx, ids: { covered: string; other: string }) {
    const client = tx as unknown as PrismaService;
    const dashboard = new PrismaAttendanceDashboard(client);
    const list = await new PrismaAttendanceBoard(client).listUnmarkedEmployees({ ...period, ...allRows, employeeIds: [ids.covered, ids.other] });
    const card = await dashboard.listDashboardCardRows({ card: "unknown", ...period, ...allRows });
    const totals = await dashboard.aggregateDashboardPeriod(period);
    const listed = (id: string) => list.items.filter((item) => item.employee.id === id).flatMap((item) => item.unmarkedDates).sort();
    const onCard = (id: string) => card.items.filter((item) => item.employee.id === id).map((item) => item.date).sort();
    assert.equal(list.total, list.items.length);
    assert.equal(card.total, totals.expectedSlots - totals.markedOnExpectedDays);
    assert.deepEqual(onCard(ids.covered), listed(ids.covered));
    assert.deepEqual(onCard(ids.other), listed(ids.other));
    return { covered: listed(ids.covered), other: listed(ids.other), totals };
  }

  it("leaves out only the covered days of a partly covered month", async () => {
    await withEmployees(async (tx, ids) => {
      const before = await figures(tx, ids);
      assert.deepEqual([before.covered, before.other], [expectedDays, expectedDays]);

      await cover(tx, ids.covered, { startsOn: "2026-12-08", endsOn: "2026-12-10" });
      const now = await figures(tx, ids);
      assert.deepEqual(now.covered, ["2026-12-07", "2026-12-11"]);
      assert.deepEqual(now.other, expectedDays);
      assert.deepEqual(now.totals, { ...before.totals, expectedSlots: before.totals.expectedSlots - 3 });
    });
  });

  it("drops the employee from the unmarked people when every day is covered", async () => {
    await withEmployees(async (tx, ids) => {
      const before = await figures(tx, ids);
      await cover(tx, ids.covered, { startsOn: "2026-11-01", endsOn: null });
      const now = await figures(tx, ids);
      assert.deepEqual(now.covered, []);
      assert.deepEqual(now.totals, {
        ...before.totals,
        expectedSlots: before.totals.expectedSlots - 5,
        unmarkedPeople: before.totals.unmarkedPeople - 1,
      });
    });
  });

  it("counts a covered day once it is marked, without changing the time-based figures", async () => {
    await withEmployees(async (tx, ids) => {
      await cover(tx, ids.covered, { startsOn: "2026-12-08", endsOn: null });
      const before = await figures(tx, ids);
      await mark(tx, ids.covered, { date: "2026-12-08", status: "FULL_ONSITE" });
      await mark(tx, ids.covered, { date: "2026-12-09", status: "LEAVE" });
      const now = await figures(tx, ids);
      assert.deepEqual(now.covered, ["2026-12-07"]);
      const { totals } = before;
      assert.deepEqual(now.totals, {
        ...totals,
        expectedSlots: totals.expectedSlots + 2,
        markedOnExpectedDays: totals.markedOnExpectedDays + 2,
        presentCount: totals.presentCount + 1,
        presentPeople: totals.presentPeople + 1,
        onLeaveCount: totals.onLeaveCount + 1,
        onLeavePeople: totals.onLeavePeople + 1,
      });
    });
  });

  it("ignores exceptions of another type or another period", async () => {
    await withEmployees(async (tx, ids) => {
      const before = await figures(tx, ids);
      await cover(tx, ids.covered, { startsOn: "2026-12-01", endsOn: null, type: "SALARY_OUTSIDE_SYSTEM" });
      await cover(tx, ids.covered, { startsOn: "2026-11-01", endsOn: "2026-12-06" });
      await cover(tx, ids.covered, { startsOn: "2026-12-12", endsOn: null });
      assert.deepEqual(await figures(tx, ids), before);
    });
  });
});

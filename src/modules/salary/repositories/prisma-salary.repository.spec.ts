// Purpose: Cover the payroll write guards: every write locks the period row first, finalized periods stay untouched, and unique collisions become conflicts.
// Boundary: A stub Prisma client records calls. No database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { ConflictError } from "../../../common/domain-errors";
import { PrismaService } from "../../../database/prisma.service";
import { FullCalculation, NewPayslip } from "../types";
import { PrismaSalaryRepository } from "./prisma-salary.repository";

const payslip: NewPayslip = {
  employeeId: "e1",
  salaryRateId: "r1",
  baseAmount: "100.00",
  currencyCode: "PKR",
  workingDays: 20,
  payableDays: 20,
  unpaidDays: 0,
  extraDays: 0,
  netAmount: "100.00",
};
const full: FullCalculation = { fingerprint: "f1", skipped: [{ employeeId: "e2", reason: "NO_SALARY_RATE" }] };

function setup(options: { status?: string; fingerprint?: string | null; payslipIds?: string[]; collide?: boolean } = {}) {
  const calls: string[] = [];
  const record = (name: string, result: unknown = {}) => async () => {
    calls.push(name);
    return result;
  };
  const write = (name: string) => async () => {
    calls.push(name);
    if (options.collide) {
      throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
    }
    return {};
  };
  const period = { id: "p1", year: 2026, month: 11, status: "FINALIZED", finalizedAt: new Date(0), finalizedById: "u1", createdAt: new Date(0), _count: { payslips: 1 } };
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      assert.match(sql.join("?"), /FROM "payroll_periods" WHERE "id" = \?::uuid FOR UPDATE/);
      calls.push("lock");
      return [{ status: options.status ?? "DRAFT", fingerprint: options.fingerprint === undefined ? "f1" : options.fingerprint }];
    },
    payslip: {
      deleteMany: record("payslip.deleteMany"),
      createMany: write("payslip.createMany"),
      create: write("payslip.create"),
      findMany: record("payslip.findMany", (options.payslipIds ?? ["s1"]).map((id) => ({ id }))),
    },
    payrollSkippedEmployee: { deleteMany: record("skipped.deleteMany"), createMany: record("skipped.createMany") },
    payrollPeriod: { update: record("period.update", period) },
  };
  const prisma = { $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx) };
  return { calls, repository: new PrismaSalaryRepository(prisma as unknown as PrismaService) };
}

describe("PrismaSalaryRepository payroll writes", () => {
  it("locks the period before replacing payslips and stores the full calculation", async () => {
    const { calls, repository } = setup();
    await repository.replacePayslips("p1", [payslip], new Date(), full);
    assert.deepEqual(calls, ["lock", "payslip.deleteMany", "payslip.createMany", "skipped.deleteMany", "skipped.createMany", "period.update"]);
  });

  it("writes nothing when the locked period is finalized", async () => {
    const { calls, repository } = setup({ status: "FINALIZED" });
    await assert.rejects(repository.replacePayslips("p1", [payslip], new Date(), full), ConflictError);
    await assert.rejects(repository.upsertPayslip("p1", payslip, new Date()), ConflictError);
    await assert.rejects(repository.finalizePeriod("p1", "u1", new Date(), { fingerprint: "f1", payslipIds: ["s1"] }), ConflictError);
    assert.deepEqual(calls, ["lock", "lock", "lock"]);
  });

  it("turns a unique collision into a conflict", async () => {
    const { repository } = setup({ collide: true });
    await assert.rejects(repository.replacePayslips("p1", [payslip], new Date(), full), ConflictError);
    await assert.rejects(repository.upsertPayslip("p1", payslip, new Date()), ConflictError);
  });

  it("finalizes only the calculation that was checked", async () => {
    const checked = { fingerprint: "f1", payslipIds: ["s1"] };
    for (const changed of [{ fingerprint: "f2" }, { fingerprint: null }, { payslipIds: ["s2"] }, { payslipIds: ["s1", "s2"] }]) {
      const { calls, repository } = setup(changed);
      await assert.rejects(repository.finalizePeriod("p1", "u1", new Date(), checked), ConflictError);
      assert.equal(calls.includes("period.update"), false);
    }
    const { calls, repository } = setup();
    assert.equal((await repository.finalizePeriod("p1", "u1", new Date(), checked)).status, "FINALIZED");
    assert.deepEqual(calls, ["lock", "payslip.findMany", "period.update"]);
  });
});

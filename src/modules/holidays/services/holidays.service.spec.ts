// Purpose: Cover the holiday edit limits: the attendance edit deadline and finalized payroll months.
// Boundary: An in-memory repository and a fixed calendar stand in for PostgreSQL and the clock. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CompanyCalendar } from "../../../common/company-calendar";
import { ConflictError, InvalidInputError, NotFoundError } from "../../../common/domain-errors";
import { HolidaysRepository } from "../repositories/holidays.repository";
import { CompanyHolidayView, UpsertHolidayCommand } from "../types/holiday.types";
import { machineRulesService } from "../../attendance/services/machine-attendance-rules-test-support";
import { HolidaysService } from "./holidays.service";

class FixedCalendar extends CompanyCalendar {
  constructor(private readonly date: string) {
    super();
  }
  today(): string {
    return this.date;
  }
  dateOf(): string {
    return this.date;
  }
}

class FakeHolidaysRepository extends HolidaysRepository {
  rows = new Map<string, CompanyHolidayView>();
  finalizedMonths = new Set<string>();

  async isPayrollMonthFinalized(date: string): Promise<boolean> {
    return this.finalizedMonths.has(date.slice(0, 7));
  }
  async listInRange(): Promise<CompanyHolidayView[]> {
    return [...this.rows.values()];
  }
  async findByDate(date: string): Promise<CompanyHolidayView | null> {
    return this.rows.get(date) ?? null;
  }
  async upsert(command: UpsertHolidayCommand): Promise<{ holiday: CompanyHolidayView; created: boolean }> {
    const created = !this.rows.has(command.date);
    const holiday = { id: command.date, date: command.date, name: command.name, createdAt: "", updatedAt: "" };
    this.rows.set(command.date, holiday);
    return { holiday, created };
  }
  async deleteByDate(date: string): Promise<boolean> {
    return this.rows.delete(date);
  }
}

function setup(today = "2026-12-15") {
  const repository = new FakeHolidaysRepository();
  return { repository, service: new HolidaysService(repository, new FixedCalendar(today), machineRulesService()) };
}

describe("HolidaysService edits", () => {
  it("creates, updates, and removes holidays in the current and future months", async () => {
    const { service } = setup();
    assert.equal((await service.upsert({ date: "2026-12-25", name: " Holiday " })).holiday.name, "Holiday");
    assert.equal((await service.upsert({ date: "2026-12-25", name: "Renamed" })).created, false);
    assert.equal((await service.upsert({ date: "2027-03-23", name: "Later" })).created, true);
    await service.remove("2026-12-25");
    await assert.rejects(service.remove("2026-12-25"), NotFoundError);
    await assert.rejects(service.remove("2026-02-30"), InvalidInputError);
  });

  it("allows edits through the attendance edit deadline and refuses them after it", async () => {
    const open = setup("2026-12-02");
    await open.service.upsert({ date: "2026-11-09", name: "Iqbal Day" });
    await open.service.remove("2026-11-09");

    const closed = setup("2026-12-03");
    await assert.rejects(closed.service.upsert({ date: "2026-11-09", name: "Iqbal Day" }), ConflictError);
    await closed.repository.upsert({ date: "2026-11-09", name: "Iqbal Day" });
    await assert.rejects(closed.service.upsert({ date: "2026-11-09", name: "Renamed" }), ConflictError);
    await assert.rejects(closed.service.remove("2026-11-09"), ConflictError);
    assert.equal(closed.repository.rows.get("2026-11-09")?.name, "Iqbal Day");
  });

  it("refuses create, update, and delete in a finalized payroll month", async () => {
    const { service, repository } = setup("2026-12-01");
    await service.upsert({ date: "2026-11-09", name: "Iqbal Day" });
    repository.finalizedMonths.add("2026-11");
    await assert.rejects(service.upsert({ date: "2026-11-10", name: "New" }), ConflictError);
    await assert.rejects(service.upsert({ date: "2026-11-09", name: "Renamed" }), ConflictError);
    await assert.rejects(service.remove("2026-11-09"), ConflictError);
    assert.deepEqual([...repository.rows.values()].map((row) => row.name), ["Iqbal Day"]);
    assert.equal((await service.upsert({ date: "2026-12-25", name: "Holiday" })).created, true);
  });
});

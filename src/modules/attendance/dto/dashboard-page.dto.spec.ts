// Purpose: Check dashboard drill-down page defaults and page-size limits.
// Boundary: Validation only. No HTTP server and no database.
import "reflect-metadata";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { PAGINATION_RULES } from "../../../config/pagination.rules";
import { DashboardCardEmployeesQueryDto, DashboardInsightEmployeesQueryDto } from "./attendance.dto";

describe("dashboard drill-down page query", () => {
  it("defaults page to 1 and pageSize to the shared page size", async () => {
    const card = plainToInstance(DashboardCardEmployeesQueryDto, { period: "today", card: "present" });
    const insight = plainToInstance(DashboardInsightEmployeesQueryDto, { period: "this_week", metric: "arrival" });
    assert.equal(card.page, 1);
    assert.equal(card.pageSize, PAGINATION_RULES.defaultPageSize);
    assert.equal(insight.page, 1);
    assert.equal(insight.pageSize, PAGINATION_RULES.defaultPageSize);
    assert.equal((await validate(card)).length, 0);
    assert.equal((await validate(insight)).length, 0);
  });

  it("rejects page 0 and a pageSize above the shared maximum", async () => {
    const card = plainToInstance(DashboardCardEmployeesQueryDto, {
      period: "today",
      card: "present",
      page: 0,
      pageSize: PAGINATION_RULES.maxPageSize + 1,
    });
    const errors = await validate(card);
    const fields = errors.map((error) => error.property).sort();
    assert.deepEqual(fields, ["page", "pageSize"]);
  });

  it("rejects pageSize 0 and accepts pageSize 1 and the shared maximum", async () => {
    const tooSmall = plainToInstance(DashboardInsightEmployeesQueryDto, {
      period: "this_week",
      metric: "arrival",
      pageSize: 0,
    });
    const low = plainToInstance(DashboardCardEmployeesQueryDto, { period: "today", card: "present", pageSize: 1 });
    const high = plainToInstance(DashboardInsightEmployeesQueryDto, {
      period: "this_week",
      metric: "arrival",
      pageSize: PAGINATION_RULES.maxPageSize,
    });
    assert.equal((await validate(tooSmall)).some((error) => error.property === "pageSize"), true);
    assert.equal((await validate(low)).length, 0);
    assert.equal((await validate(high)).length, 0);
  });

  it("accepts a department sort and rejects an unknown sort field", async () => {
    const card = plainToInstance(DashboardCardEmployeesQueryDto, {
      period: "today",
      card: "unknown",
      sortBy: "department",
      sortDir: "asc",
    });
    const insight = plainToInstance(DashboardInsightEmployeesQueryDto, {
      period: "this_week",
      metric: "arrival",
      sortBy: "nope",
    });
    assert.equal((await validate(card)).length, 0);
    assert.equal((await validate(insight)).some((error) => error.property === "sortBy"), true);
  });
});

import "reflect-metadata";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ValidationPipe } from "@nestjs/common";
import { PatchMachineAttendanceRulesDto } from "./machine-attendance-rules.dto";

describe("PatchMachineAttendanceRulesDto", () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

  async function transform(body: object): Promise<PatchMachineAttendanceRulesDto> {
    return pipe.transform(body, { type: "body", metatype: PatchMachineAttendanceRulesDto });
  }

  it("accepts overtimeAfterHours=2 and normalizes clock strings with seconds or a single-digit hour", async () => {
    const body = await transform({
      lateAfter: "09:30:00",
      halfDayMinHours: 3,
      fullDayMinHours: 6,
      lateArrivalAfter: "9:00",
      lateDepartureAfter: "18:00:59",
      overtimeAfterHours: 2,
      editDeadlineDay: 2,
    });
    assert.equal(body.lateAfter, "09:30");
    assert.equal(body.lateArrivalAfter, "09:00");
    assert.equal(body.lateDepartureAfter, "18:00");
    assert.equal(body.overtimeAfterHours, 2);
  });
});
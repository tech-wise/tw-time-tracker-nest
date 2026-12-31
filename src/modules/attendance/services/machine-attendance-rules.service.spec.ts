import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InvalidInputError } from "../../../common/domain-errors";
import { defaultMachineRulesView, machineRulesService } from "./machine-attendance-rules-test-support";

describe("MachineAttendanceRulesService", () => {
  it("returns cached rules and dashboard late minutes", async () => {
    const service = machineRulesService();
    await service.reload();
    assert.equal(service.get().lateAfter, "09:30");
    assert.equal(service.lateAfterMinutes(), 9 * 60 + 30);
    assert.equal(service.lateDepartureAfterMinutes(), 18 * 60);
    assert.equal(service.overtimeThresholdMinutes(), 9 * 60);
    assert.deepEqual(service.deviceRules(), {
      halfDayMinHours: 3,
      fullDayMinHours: 6,
      lateArrivalAfter: "11:00",
    });
  });

  it("persists patches and refreshes the cache", async () => {
    const service = machineRulesService();
    await service.reload();
    const updated = await service.update({ lateAfter: "10:00", halfDayMinHours: 2, fullDayMinHours: 5 });
    assert.equal(updated.lateAfter, "10:00");
    assert.equal(service.get().fullDayMinHours, 5);
    assert.equal(service.lateAfterMinutes(), 10 * 60);
  });

  it("rejects invalid clock times and hour bands", async () => {
    const service = machineRulesService(defaultMachineRulesView());
    await assert.rejects(service.update({ lateAfter: "25:00" }), InvalidInputError);
    await assert.rejects(service.update({ halfDayMinHours: 6, fullDayMinHours: 3 }), InvalidInputError);
  });

  it("creates the singleton on first update when the row was missing", async () => {
    const service = machineRulesService(null);
    const updated = await service.update({ lateAfter: "10:15" });
    assert.equal(updated.lateAfter, "10:15");
    assert.equal(service.get().halfDayMinHours, 3);
  });
});
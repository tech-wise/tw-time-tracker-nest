// Purpose: Check that ZKTeco punches become device punches and that retries are reported as skipped.
// Boundary: Maps and attendance are fakes. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError } from "../../../common/domain-errors";
import { DeviceMapRepository } from "../repositories/device-map.repository";
import { AttendanceEntry, DeviceEmployeeMapView } from "../types";
import { AttendanceService } from "./attendance.service";
import { ZktecoPunchService } from "./zkteco-punch.service";

const map: DeviceEmployeeMapView = {
  id: "m1",
  deviceSerial: "K50",
  deviceUserId: "1001",
  employeeId: "e1",
  employeeCode: "TE2501010",
  createdAt: "2026-12-23T00:00:00.000Z",
  updatedAt: "2026-12-23T00:00:00.000Z",
};

function entry(checkInAt: string | null, checkOutAt: string | null): AttendanceEntry {
  return {
    employeeId: "e1",
    date: "2026-12-23",
    status: "FULL_ONSITE",
    label: "Full on-site",
    note: null,
    source: "DEVICE",
    checkInAt,
    checkOutAt,
    markedBy: null,
    updatedAt: "2026-12-23T04:05:12.000Z",
  };
}

function service(options: { mapped?: boolean; mark?: AttendanceEntry | null; punch?: () => Promise<unknown> }) {
  const punches: Date[] = [];
  const maps = {
    find: async () => (options.mapped === false ? null : map),
  } as unknown as DeviceMapRepository;
  const attendance = {
    markOn: async () => options.mark ?? null,
    punch: async (command: { punchedAt: Date }) => {
      punches.push(command.punchedAt);
      if (options.punch) {
        return options.punch();
      }
      return { punch: "IN", attendance: entry(command.punchedAt.toISOString(), null) };
    },
  } as unknown as AttendanceService;
  const zkteco = new ZktecoPunchService(maps, attendance, { timeZone: "Asia/Karachi", zktecoSerials: ["K50"] } as never);
  const send = (deviceUserId = "1001", punchedAt = "2026-12-23 09:05:12") => zkteco.receivePunch({ deviceSerial: "K50", deviceUserId, punchedAt });
  return { send, punches };
}

describe("ZktecoPunchService", () => {
  it("records a punch at the machine time in the company zone", async () => {
    const { send, punches } = service({});
    assert.deepEqual(await send(), { outcome: "RECORDED", reason: null });
    assert.deepEqual(punches.map((punch) => punch.toISOString()), ["2026-12-23T04:05:12.000Z"]);
  });

  it("does not punch again when the same second is retried", async () => {
    const { send, punches } = service({ mark: entry("2026-12-23T04:05:12.000Z", null) });
    assert.equal((await send()).outcome, "DUPLICATE");
    assert.equal(punches.length, 0);
  });

  it("skips an unknown user without punching", async () => {
    const { send, punches } = service({ mapped: false });
    assert.equal((await send("9999")).outcome, "UNKNOWN_USER");
    assert.equal(punches.length, 0);
  });

  it("passes on a later punch after the day already has check-in and check-out", async () => {
    const { send, punches } = service({ mark: entry("2026-12-23T04:00:00.000Z", "2026-12-23T13:00:00.000Z") });
    assert.equal((await send("1001", "2026-12-23 19:00:00")).outcome, "RECORDED");
    assert.equal(punches.length, 1);
  });

  it("fails when storing a punch fails", async () => {
    const failure = new Error("connection lost");
    const { send } = service({
      punch: async () => {
        throw failure;
      },
    });
    await assert.rejects(send(), failure);
  });

  it("reports a punch refused by an attendance rule", async () => {
    for (const [refusal, reason] of [
      [new ConflictError("locked"), "locked"],
      [new InvalidInputError([{ field: "date", message: "future" }]), "future"],
    ] as const) {
      const { send } = service({
        punch: async () => {
          throw refusal;
        },
      });
      assert.deepEqual(await send(), { outcome: "REFUSED", reason });
    }
  });

  it("leaves a manual mark alone and reports a repeat scan", async () => {
    const manual = service({ mark: { ...entry(null, null), source: "MANUAL" } });
    assert.equal((await manual.send()).outcome, "MANUAL_MARK");
    assert.equal(manual.punches.length, 0);

    const repeat = service({
      mark: entry("2026-12-23T04:05:00.000Z", null),
      punch: async () => ({ punch: "IGNORED", attendance: entry("2026-12-23T04:05:00.000Z", null) }),
    });
    assert.equal((await repeat.send()).outcome, "IGNORED");
  });
});

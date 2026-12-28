// Purpose: Check that ADMS lines become device punches and that retries stay acknowledged.
// Boundary: Maps and attendance are fakes. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError } from "../../../common/domain-errors";
import { DeviceMapRepository } from "../repositories/device-map.repository";
import { AttendanceEntry, DeviceEmployeeMapView } from "../types";
import { AttendanceService } from "./attendance.service";
import { ZktecoAdmsService } from "./zkteco-adms.service";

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

function service(options: { mapped?: boolean; unknownUser?: string; mark?: AttendanceEntry | null; punch?: () => Promise<unknown> }) {
  const punches: Date[] = [];
  const maps = {
    find: async (_serial: string, user: string) => (options.mapped === false || user === options.unknownUser ? null : map),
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
  const adms = new ZktecoAdmsService(maps, attendance, { timeZone: "Asia/Karachi" } as never);
  return { adms, punches };
}

describe("ZktecoAdmsService", () => {
  it("returns the handshake option block", () => {
    const { adms } = service({});
    const body = adms.handshake("K50");
    assert.match(body, /^GET OPTION FROM: K50\n/);
    assert.match(body, /TimeZone=5/);
  });

  it("records the first ATTLOG line as a punch", async () => {
    const { adms, punches } = service({});
    const reply = await adms.receiveAttlog("K50", "1001\t2026-12-23 09:05:12\t0\t1");
    assert.equal(reply, "OK: 1");
    assert.equal(punches.length, 1);
  });

  it("does not punch again when the same second is retried", async () => {
    const { adms, punches } = service({ mark: entry("2026-12-23T04:05:12.000Z", null) });
    const reply = await adms.receiveAttlog("K50", "1001\t2026-12-23 09:05:12\t0\t1");
    assert.equal(reply, "OK: 0");
    assert.equal(punches.length, 0);
  });

  it("acknowledges an unknown user without punching", async () => {
    const { adms, punches } = service({ mapped: false });
    const reply = await adms.receiveAttlog("K50", "9999\t2026-12-23 09:05:12\t0\t1");
    assert.equal(reply, "OK: 0");
    assert.equal(punches.length, 0);
  });

  it("acknowledges a day that already has check-in and check-out", async () => {
    const { adms, punches } = service({
      mark: entry("2026-12-23T04:00:00.000Z", "2026-12-23T13:00:00.000Z"),
      punch: async () => {
        throw new ConflictError("This employee already has check-in and check-out for today");
      },
    });
    const reply = await adms.receiveAttlog("K50", "1001\t2026-12-23 19:00:00\t1\t1");
    assert.equal(reply, "OK: 0");
    assert.equal(punches.length, 0);
  });

  it("stores mapped punches that share an upload with an unknown user", async () => {
    const { adms, punches } = service({ unknownUser: "9999" });
    const reply = await adms.receiveAttlog("K50", "9999\t2026-12-23 09:00:00\t0\t1\n1001\t2026-12-23 09:05:12\t0\t1");
    assert.equal(reply, "OK: 1");
    assert.equal(punches.length, 1);
  });

  it("fails the upload when storing a punch fails", async () => {
    const failure = new Error("connection lost");
    const { adms } = service({
      punch: async () => {
        throw failure;
      },
    });
    await assert.rejects(adms.receiveAttlog("K50", "1001\t2026-12-23 09:05:12\t0\t1"), failure);
  });

  it("acknowledges a punch refused by an attendance rule", async () => {
    for (const refusal of [new ConflictError("locked"), new InvalidInputError([{ field: "date", message: "future" }])]) {
      const { adms } = service({
        punch: async () => {
          throw refusal;
        },
      });
      assert.equal(await adms.receiveAttlog("K50", "1001\t2026-12-23 09:05:12\t0\t1"), "OK: 0");
    }
  });

  it("leaves a manual mark alone and does not count a repeat scan", async () => {
    const manual = service({ mark: { ...entry(null, null), source: "MANUAL" } });
    assert.equal(await manual.adms.receiveAttlog("K50", "1001\t2026-12-23 09:05:12\t0\t1"), "OK: 0");
    assert.equal(manual.punches.length, 0);

    const repeat = service({
      mark: entry("2026-12-23T04:05:00.000Z", null),
      punch: async () => ({ punch: "IGNORED", attendance: entry("2026-12-23T04:05:00.000Z", null) }),
    });
    assert.equal(await repeat.adms.receiveAttlog("K50", "1001\t2026-12-23 09:05:12\t0\t1"), "OK: 0");
  });
});

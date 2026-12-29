// Purpose: Check that ZKTeco punches become device punches and that retries are reported as skipped.
// Boundary: Employees and attendance are fakes. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictError, InvalidInputError } from "../../../common/domain-errors";
import { EmployeesService } from "../../employees/services/employees.service";
import { AttendanceEntry } from "../types";
import { AttendanceService } from "./attendance.service";
import { ZktecoPunchService } from "./zkteco-punch.service";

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

function service(options: { mark?: AttendanceEntry | null; punch?: () => Promise<unknown> }) {
  const punches: Date[] = [];
  const lookups: number[] = [];
  const employees = {
    findByEmployeeNumber: async (employeeNumber: number) => {
      lookups.push(employeeNumber);
      return employeeNumber === 12 ? { id: "e1", employeeId: "TE2501010" } : null;
    },
  } as unknown as EmployeesService;
  const attendance = {
    markOn: async () => options.mark ?? null,
    punch: async (command: { employeeCode: string; punchedAt: Date }) => {
      assert.equal(command.employeeCode, "TE2501010");
      punches.push(command.punchedAt);
      if (options.punch) {
        return options.punch();
      }
      return { punch: "IN", attendance: entry(command.punchedAt.toISOString(), null) };
    },
  } as unknown as AttendanceService;
  const zkteco = new ZktecoPunchService(employees, attendance, { timeZone: "Asia/Karachi", zktecoSerials: ["K50"] } as never);
  const send = (deviceUserId = "12", punchedAt = "2026-12-23 09:05:12") => zkteco.receivePunch({ deviceSerial: "K50", deviceUserId, punchedAt });
  return { send, punches, lookups };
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

  it("skips a number no employee has", async () => {
    const { send, punches } = service({});
    assert.equal((await send("13")).outcome, "UNKNOWN_USER");
    assert.equal(punches.length, 0);
  });

  it("ignores leading zeros in the machine user ID", async () => {
    const { send } = service({});
    assert.equal((await send("0012")).outcome, "RECORDED");
  });

  it("skips an ID that cannot be an employee number without looking it up", async () => {
    const { send, punches, lookups } = service({});
    for (const id of ["TE2501010", "0", "-12", "12.0", "1e1", "0x0c", "2147483648", "9".repeat(32)]) {
      assert.equal((await send(id)).outcome, "UNKNOWN_USER", id);
    }
    assert.deepEqual([punches.length, lookups.length], [0, 0]);
  });

  it("passes on a later punch after the day already has check-in and check-out", async () => {
    const { send, punches } = service({ mark: entry("2026-12-23T04:00:00.000Z", "2026-12-23T13:00:00.000Z") });
    assert.equal((await send("12", "2026-12-23 19:00:00")).outcome, "RECORDED");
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

// Purpose: Cover the device punch write guards and that a manual edit leaves sessions alone.
// Boundary: A stub Prisma client records calls. No database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PrismaService } from "../../../database/prisma.service";
import { DevicePunchWrite } from "./attendance.repository";
import { PrismaAttendanceRecords } from "./prisma-attendance-records";

const checkIn = new Date("2026-12-15T09:00:00.000Z");
const checkOut = new Date("2026-12-15T13:00:00.000Z");
const row = {
  id: "r1",
  employeeId: "e1",
  date: new Date("2026-12-15T00:00:00.000Z"),
  status: "HALF_ONSITE",
  note: null,
  source: "DEVICE",
  checkInAt: checkIn,
  checkOutAt: checkOut,
  markedBy: null,
  updatedAt: checkOut,
};
const stored = { id: "s1", attendanceRecordId: "r1", checkInAt: checkIn, checkOutAt: checkOut };
const command: DevicePunchWrite = {
  employeeId: "e1",
  date: "2026-12-15",
  status: "HALF_ONSITE",
  checkInAt: checkIn,
  checkOutAt: checkOut,
  previous: { checkInAt: checkIn, checkOutAt: checkOut },
  previousSessions: [{ id: "s1", attendanceRecordId: "r1", checkInAt: checkIn.toISOString(), checkOutAt: checkOut.toISOString() }],
  session: { kind: "OPEN", checkInAt: new Date("2026-12-15T14:00:00.000Z") },
};

function setup(options: { updated?: number; sessions?: unknown[] } = {}) {
  const calls: string[] = [];
  const wheres: unknown[] = [];
  const created: unknown[] = [];
  const client = {
    attendanceRecord: {
      updateMany: async (args: { where: unknown }) => {
        wheres.push(args.where);
        return { count: options.updated ?? 1 };
      },
      create: async (args: { data: unknown }) => {
        created.push(args.data);
        return row;
      },
      findUniqueOrThrow: async () => row,
      upsert: async () => row,
    },
    attendanceSession: {
      findMany: async () => options.sessions ?? [stored],
      create: async () => calls.push("create"),
      updateMany: async () => {
        calls.push("close");
        return { count: 1 };
      },
    },
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
  };
  return { records: new PrismaAttendanceRecords(client as unknown as PrismaService), calls, wheres, created };
}

describe("PrismaAttendanceRecords device punches", () => {
  it("updates only the device row that was read and opens the session", async () => {
    const { records, calls, wheres } = setup();
    await records.writeDevicePunch(command);
    assert.deepEqual(wheres, [{ employeeId: "e1", date: row.date, source: "DEVICE", checkInAt: checkIn, checkOutAt: checkOut }]);
    assert.deepEqual(calls, ["create"]);
  });

  it("refuses when the row or its sessions changed", async () => {
    for (const options of [{ updated: 0 }, { sessions: [stored, { ...stored, id: "s2", checkOutAt: null }] }]) {
      const { records, calls } = setup(options);
      await assert.rejects(records.writeDevicePunch(command), /attendance day changed/);
      assert.deepEqual(calls, []);
    }
  });

  it("stores a day without times and without a session", async () => {
    const { records, calls, created } = setup({ sessions: [] });
    await records.writeDevicePunch({
      ...command,
      status: "FULL_ONSITE",
      checkInAt: null,
      checkOutAt: null,
      previous: null,
      previousSessions: [],
      session: null,
    });
    assert.deepEqual(created, [
      { employeeId: "e1", date: row.date, status: "FULL_ONSITE", source: "DEVICE", note: null, markedById: null, checkInAt: null, checkOutAt: null },
    ]);
    assert.deepEqual(calls, []);
  });

  it("does not touch sessions on a manual edit", async () => {
    const { records, calls } = setup();
    await records.upsert({ employeeId: "e1", date: "2026-12-15", status: "FULL_ONSITE", markedById: "u1", checkInAt: checkIn, checkOutAt: checkOut });
    assert.deepEqual(calls, []);
  });
});

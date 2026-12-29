// Purpose: Cover how the emergency contact names and relationship are written and read back.
// Boundary: A stub Prisma client holds one contact row. No database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PrismaService } from "../../../database/prisma.service";
import { PrismaEmployeesRepository } from "./prisma-employees.repository";

const contact = { firstName: "Ali", lastName: "Khan", phoneNumber: "+923001110099" };

function setup(stored: Record<string, unknown> | null = null) {
  let emergencyContact = stored;
  const row = () => ({
    id: "e1",
    employeeId: "TE2501010",
    employeeNumber: 1,
    firstName: "Sara",
    lastName: "Khan",
    email: "sara.khan@tw.local",
    phoneNumber: null,
    designation: "Software Engineer",
    joiningDate: new Date("2026-12-01T00:00:00.000Z"),
    employmentStatus: "PROBATION",
    department: { id: "d1", code: "TE", name: "Engineering" },
    user: null,
    emergencyContact,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });
  const client = {
    employee: { findUnique: async () => row(), findUniqueOrThrow: async () => row(), update: async () => row() },
    employeeEmergencyContact: {
      upsert: async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
        emergencyContact = emergencyContact ? { ...emergencyContact, ...args.update } : args.create;
      },
    },
  };
  const prisma = { ...client, $transaction: async (work: (tx: typeof client) => Promise<unknown>) => work(client) };
  return new PrismaEmployeesRepository(prisma as unknown as PrismaService);
}

describe("PrismaEmployeesRepository emergency contact", () => {
  it("stores the relationship and returns it", async () => {
    const updated = await setup().update("e1", { emergencyContact: { ...contact, relationship: "Brother" } });
    assert.deepEqual(updated.emergencyContact, { ...contact, contactEmployeeCode: null, relationship: "Brother" });
  });

  it("returns null for a contact saved before the field existed", async () => {
    const found = await setup({ ...contact, contactEmployeeCode: null, relationship: null }).findById("e1");
    assert.equal(found?.emergencyContact?.relationship, null);
  });

  it("stores missing names as null and returns them as null", async () => {
    const updated = await setup({ ...contact, contactEmployeeCode: null, relationship: null }).update("e1", {
      emergencyContact: { phoneNumber: contact.phoneNumber, relationship: "Home" },
    });
    assert.deepEqual(updated.emergencyContact, { firstName: null, lastName: null, phoneNumber: contact.phoneNumber, contactEmployeeCode: null, relationship: "Home" });
  });

  it("clears the relationship when the replacing contact leaves it out", async () => {
    const repository = setup({ ...contact, contactEmployeeCode: null, relationship: "Cousin" });
    const updated = await repository.update("e1", { emergencyContact: contact });
    assert.equal(updated.emergencyContact?.relationship, null);
  });
});

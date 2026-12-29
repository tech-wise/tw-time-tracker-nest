// Purpose: Check the emergency contact in the employee create and update bodies, including the optional names and relationship.
// Boundary: Validation only. No HTTP server and no database.
import "reflect-metadata";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ValidationPipe } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CreateEmployeeDto, UpdateEmployeeDto } from "./employees.dto";

const contact = { firstName: "Ali", lastName: "Khan", phoneNumber: "+923001110099" };

async function check(emergencyContact: unknown): Promise<{ body: UpdateEmployeeDto; invalid: string[] }> {
  const body = plainToInstance(UpdateEmployeeDto, { emergencyContact });
  const errors = await validate(body);
  return { body, invalid: errors.flatMap((error) => (error.children ?? []).map((child) => child.property)) };
}

describe("emergency contact relationship", () => {
  it("accepts any text and keeps it as typed, without surrounding spaces", async () => {
    for (const [sent, stored] of [["Brother", "Brother"], [" home ", "home"], ["Brother-in-law #2", "Brother-in-law #2"], ["\u0628\u06be\u0627\u0626\u06cc", "\u0628\u06be\u0627\u0626\u06cc"]]) {
      const { body, invalid } = await check({ ...contact, relationship: sent });
      assert.deepEqual(invalid, []);
      assert.equal(body.emergencyContact?.relationship, stored);
    }
  });

  it("accepts a contact without a relationship and treats a blank one as none", async () => {
    assert.deepEqual((await check(contact)).invalid, []);
    assert.deepEqual((await check({ ...contact, relationship: null })).invalid, []);
    for (const relationship of ["", "   "]) {
      const { body, invalid } = await check({ ...contact, relationship });
      assert.deepEqual(invalid, []);
      assert.equal(body.emergencyContact?.relationship, null);
    }
  });

  it("limits it to 20 characters after trimming and rejects a value that is not text", async () => {
    assert.deepEqual((await check({ ...contact, relationship: ` ${"a".repeat(20)} ` })).invalid, []);
    assert.deepEqual((await check({ ...contact, relationship: "a".repeat(21) })).invalid, ["relationship"]);
    assert.deepEqual((await check({ ...contact, relationship: 5 })).invalid, ["relationship"]);
  });
});

describe("emergency contact names", () => {
  const { phoneNumber } = contact;
  // The same pipe options as main.ts, so the messages are the ones a client receives.
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const employee = {
    employeeId: "TE2501010",
    firstName: "Sara",
    lastName: "Khan",
    email: "sara.khan@tw.local",
    departmentId: "7f0c1f5e-6d0b-4c57-9d0e-0f6a6f1b2c3d",
    joiningDate: "2026-12-01",
    employmentStatus: "PROBATION",
    designation: "Software Engineer",
  };
  const bodies = [
    { name: "create", metatype: CreateEmployeeDto, base: employee },
    { name: "update", metatype: UpdateEmployeeDto, base: {} },
  ];

  async function messages(metatype: typeof CreateEmployeeDto | typeof UpdateEmployeeDto, body: object): Promise<string[]> {
    try {
      await pipe.transform(body, { type: "body", metatype });
      return [];
    } catch (error) {
      return ((error as { getResponse(): { message: string[] } }).getResponse()).message;
    }
  }

  for (const { name, metatype, base } of bodies) {
    it(`accepts either name or only a relationship on ${name}`, async () => {
      for (const part of [{ firstName: "Ali" }, { lastName: "Khan" }, { relationship: "Home" }]) {
        assert.deepEqual(await messages(metatype, { ...base, emergencyContact: { phoneNumber, ...part } }), []);
      }
    });

    it(`refuses a contact with only a phone on ${name}`, async () => {
      const refused = ["emergencyContact must have a first name, a last name, or a relationship"];
      assert.deepEqual(await messages(metatype, { ...base, emergencyContact: { phoneNumber } }), refused);
      assert.deepEqual(await messages(metatype, { ...base, emergencyContact: { phoneNumber, firstName: " ", lastName: "", relationship: "" } }), refused);
      assert.deepEqual(await messages(metatype, { ...base, emergencyContact: { phoneNumber, contactEmployeeCode: "TE2501099" } }), refused);
    });

    it(`still requires the phone and leaves the whole contact optional on ${name}`, async () => {
      const missing = await messages(metatype, { ...base, emergencyContact: { firstName: "Ali" } });
      assert.ok(missing.length > 0 && missing.every((message) => message.includes("phoneNumber")));
      assert.deepEqual(await messages(metatype, base), []);
      assert.deepEqual(await messages(metatype, { ...base, emergencyContact: null }), []);
    });
  }

  it("trims names, turns a blank one into null, and limits each to 100 characters", async () => {
    const { body, invalid } = await check({ phoneNumber, firstName: " Ali ", lastName: "  " });
    assert.deepEqual(invalid, []);
    assert.equal(body.emergencyContact?.firstName, "Ali");
    assert.equal(body.emergencyContact?.lastName, null);
    assert.deepEqual((await check({ phoneNumber, firstName: "a".repeat(100), lastName: "b".repeat(100) })).invalid, []);
    assert.deepEqual((await check({ phoneNumber, firstName: "a".repeat(101), lastName: "b".repeat(101) })).invalid.sort(), ["firstName", "lastName"]);
  });
});

// Purpose: Check that one bridge punch goes through the employee number and the attendance session rules.
// Boundary: Fakes for employees and storage. No HTTP server.
import "reflect-metadata";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { InvalidInputError, PermissionDeniedError } from "../../../common/domain-errors";
import { ZktecoPunchDto } from "../dto/zkteco-punch.dto";
import { DeviceWebhookGuard } from "../guards/device-webhook.guard";
import { deviceConfig, employees, record, service } from "../services/attendance-test-support";
import { ZktecoPunchService } from "../services/zkteco-punch.service";
import { AttendanceRecordView } from "../types";
import { ZktecoPunchController } from "./zkteco-punch.controller";

function bridge(rows: AttendanceRecordView[] = []) {
  const { service: attendance, repository } = service(rows);
  const zkteco = new ZktecoPunchService(employees, attendance, { ...deviceConfig, zktecoSerials: ["K50"] });
  const controller = new ZktecoPunchController(zkteco);
  const send = async (punchedAt: string, deviceUserId = "1", deviceSerial = "K50") =>
    (await controller.punch({ deviceSerial, deviceUserId, punchedAt })).data;
  return { send, repository, attendance };
}

describe("ZktecoPunchController", () => {
  it("is protected by the device secret guard", () => {
    assert.deepEqual(Reflect.getMetadata(GUARDS_METADATA, ZktecoPunchController), [DeviceWebhookGuard]);
  });

  it("opens and closes sessions and applies the machine status rules", async () => {
    const { send, repository, attendance } = bridge();
    assert.deepEqual(await send("2026-12-15 09:00:00"), { outcome: "RECORDED", reason: null });
    assert.equal((await send("2026-12-15 10:00:00")).outcome, "RECORDED");
    assert.equal(repository.sessions.length, 1);
    assert.equal(repository.sessions[0].checkOutAt, "2026-12-15T10:00:00.000Z");
    assert.equal((await attendance.markOn("e1", new Date("2026-12-15T10:00:00.000Z")))?.status, "LEAVE");
  });

  it("reports duplicate and repeat punches", async () => {
    const { send } = bridge();
    await send("2026-12-15 09:00:00");
    assert.equal((await send("2026-12-15 09:00:00")).outcome, "DUPLICATE");
    assert.equal((await send("2026-12-15 09:02:00")).outcome, "IGNORED");
  });

  it("skips unknown users, manual marks, and refused punches", async () => {
    const { send } = bridge([record("e1", "2026-12-15", "FULL_ONSITE", { source: "MANUAL" })]);
    assert.equal((await send("2026-12-15 09:00:00", "9999")).outcome, "UNKNOWN_USER");
    assert.equal((await send("2026-12-15 09:00:00")).outcome, "MANUAL_MARK");
    const refused = await send("2026-12-15 09:00:00", "3");
    assert.equal(refused.outcome, "REFUSED");
    assert.ok(refused.reason);
  });

  it("rejects an unlisted serial and an impossible time", async () => {
    const { send } = bridge();
    await assert.rejects(send("2026-12-15 09:00:00", "1", "OTHER"), PermissionDeniedError);
    await assert.rejects(send("2026-02-30 09:00:00"), InvalidInputError);
    await assert.rejects(send("2026-12-15 24:00:00"), InvalidInputError);
  });

  it("accepts only one well-formed punch", async () => {
    const check = (body: object) => validate(plainToInstance(ZktecoPunchDto, body), { whitelist: true, forbidNonWhitelisted: true });
    const punch = { deviceSerial: "K50", deviceUserId: "1", punchedAt: "2026-12-15 09:00:00" };
    assert.equal((await check(punch)).length, 0);
    assert.ok((await check({ ...punch, punchedAt: "2026-12-15T09:00:00Z" })).length > 0);
    assert.ok((await check({ punches: [punch] })).length > 0);
  });
});

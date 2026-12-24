// Purpose: Check that only an allowed machine serial may call the ADMS routes.
// Boundary: No HTTP server. The guard reads the query string from a fake request.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UnauthorizedException } from "@nestjs/common";
import { ZktecoDeviceGuard } from "./zkteco-device.guard";

function context(serial: string | undefined) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ query: serial === undefined ? {} : { SN: serial } }),
    }),
  } as never;
}

describe("ZktecoDeviceGuard", () => {
  const guard = new ZktecoDeviceGuard({ zktecoSerials: ["K50"] } as never);

  it("accepts a listed serial", () => {
    assert.equal(guard.canActivate(context("K50")), true);
  });

  it("rejects an unknown serial", () => {
    assert.throws(() => guard.canActivate(context("OTHER")), UnauthorizedException);
  });

  it("rejects a missing serial", () => {
    assert.throws(() => guard.canActivate(context(undefined)), UnauthorizedException);
  });
});

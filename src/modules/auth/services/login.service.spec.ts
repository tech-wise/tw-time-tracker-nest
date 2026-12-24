// Purpose: Cover the sign-in branches that do not need PostgreSQL.
// Boundary: Adapters are fakes. No HTTP calls.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AccountInactiveError, InvalidCredentialsError, LoginCooldownError } from "../errors/auth.errors";
import { FakeRepo, meta, now, service, user } from "./login-test-support";

describe("LoginService", () => {
  it("uses the same error for an unknown email and a wrong password", async () => {
    const unknown = new FakeRepo();
    const wrong = new FakeRepo();
    wrong.found = user();
    await assert.rejects(() => service(unknown).login.login({ email: "missing@tw.local", password: "x", deviceToken: null, deviceId: null, meta }), InvalidCredentialsError);
    await assert.rejects(() => service(wrong).login.login({ email: "ceo@tw.local", password: "bad", deviceToken: null, deviceId: null, meta }), InvalidCredentialsError);
  });

  it("starts a cooldown on the third wrong password and does not check the password during it", async () => {
    const repo = new FakeRepo();
    repo.found = user({ failedLoginCount: 2 });
    await assert.rejects(() => service(repo).login.login({ email: "ceo@tw.local", password: "bad", deviceToken: null, deviceId: null, meta }), LoginCooldownError);
    assert.equal(repo.failedCount, 3);
    repo.found = user({ failedLoginCount: 3, cooldownUntil: new Date(now.getTime() + 60_000) });
    await assert.rejects(() => service(repo).login.login({ email: "ceo@tw.local", password: "correct-password", deviceToken: null, deviceId: null, meta }), LoginCooldownError);
    assert.equal(repo.attempts.at(-1), "cooldown");
  });

  it("refuses a resigned administrator even when the user row is still active", async () => {
    const repo = new FakeRepo();
    repo.found = user({ employmentStatus: "RESIGNED" });
    await assert.rejects(
      () => service(repo).login.login({ email: "ceo@tw.local", password: "correct-password", deviceToken: null, deviceId: null, meta }),
      AccountInactiveError,
    );
    assert.equal(repo.attempts.at(-1), "inactive");
  });

  it("asks for a one-time password when the device is not trusted", async () => {
    const repo = new FakeRepo();
    repo.found = user();
    const { login, mail } = service(repo);
    const result = await login.login({ email: "ceo@tw.local", password: "correct-password", deviceToken: null, deviceId: null, meta });
    assert.equal(result.kind, "otp_required");
    assert.equal(mail.sent, 1);
  });

  it("creates a session when the device cookie matches", async () => {
    const repo = new FakeRepo();
    repo.found = user();
    repo.device = { id: "device-1", deviceId: "browser-1" };
    const result = await service(repo).login.login({
      email: "ceo@tw.local",
      password: "correct-password",
      deviceToken: "device",
      deviceId: null,
      meta,
    });
    assert.equal(result.kind, "session");
    assert.ok(result.kind === "session" && result.deviceId === "browser-1" && result.deviceToken);
  });

  it("still requires the password when the device cookie matches", async () => {
    const repo = new FakeRepo();
    repo.found = user();
    repo.device = { id: "device-1", deviceId: "browser-1" };
    await assert.rejects(
      () => service(repo).login.login({ email: "ceo@tw.local", password: "bad", deviceToken: "device", deviceId: null, meta }),
      InvalidCredentialsError,
    );
  });

  it("asks for a code when the device cookie matches no active device", async () => {
    const repo = new FakeRepo();
    repo.found = user();
    const { login, mail } = service(repo);
    const result = await login.login({
      email: "ceo@tw.local",
      password: "correct-password",
      deviceToken: "revoked-or-unknown",
      deviceId: null,
      meta,
    });
    assert.equal(result.kind, "otp_required");
    assert.ok(result.kind === "otp_required" && result.deviceId);
    assert.equal(mail.sent, 1);
  });

  it("binds the access token to the refresh family it created", async () => {
    const repo = new FakeRepo();
    repo.found = user();
    repo.device = { id: "device-1", deviceId: "browser-1" };
    const result = await service(repo).login.login({
      email: "ceo@tw.local",
      password: "correct-password",
      deviceToken: "device",
      deviceId: null,
      meta,
    });
    assert.equal(result.kind, "session");
    assert.equal(repo.families.length, 1);
    assert.ok(result.kind === "session" && result.accessToken === `access:user-1:${repo.families[0]}`);
  });
});

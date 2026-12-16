// Purpose: Check failure and success envelopes.
// Boundary: No HTTP server and no database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequestException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { AccountBlockedError, InvalidCredentialsError, LoginCooldownError, MustChangePasswordError } from "../modules/auth/errors/auth.errors";
import { accepted, created, crudCreated, crudDeleted, crudUpdated, isControllerResult, mapException, ok, recordAdded, successBody } from "./api-response";
import { ConflictError, InvalidInputError, NotFoundError } from "./domain-errors";
import { Messages } from "./messages";

const requestId = "req-test-1";

describe("api response", () => {
  it("wraps a success payload with the request id and catalog message", () => {
    assert.deepEqual(successBody({ status: "ok" }, requestId, Messages.health.live), {
      success: true,
      requestId,
      message: Messages.health.live,
      data: { status: "ok" },
    });
  });

  it("marks ok, created, and accepted results for the envelope interceptor", () => {
    const body = ok(Messages.auth.sessionLoaded, { id: "1" });
    assert.equal(isControllerResult(body), true);
    assert.equal(body.message, Messages.auth.sessionLoaded);
    assert.deepEqual(body.data, { id: "1" });
    assert.equal(created(Messages.auth.sessionCreated, {}).message, Messages.auth.sessionCreated);
    assert.equal(accepted(Messages.auth.loginCodeSent, {}).message, Messages.auth.loginCodeSent);
  });

  it("uses the shared CRUD catalog messages", () => {
    assert.equal(crudCreated({ id: "1" }).message, Messages.common.created);
    assert.equal(recordAdded({ id: "1" }).message, Messages.common.recordAdded);
    assert.equal(crudUpdated({ id: "1" }).message, Messages.common.updated);
    assert.equal(crudDeleted().message, Messages.common.deleted);
    assert.deepEqual(crudDeleted().data, {});
  });

  it("maps credential and cooldown failures to stable codes", () => {
    const credentials = mapException(new InvalidCredentialsError(), requestId);
    assert.equal(credentials.status, 401);
    assert.equal(credentials.body.error.code, "INVALID_CREDENTIALS");
    assert.equal(credentials.body.error.message, Messages.errors.invalidCredentials);

    const cooldown = mapException(new LoginCooldownError(42), requestId);
    assert.equal(cooldown.status, 429);
    assert.equal(cooldown.body.error.code, "LOGIN_COOLDOWN");
    assert.equal(cooldown.body.error.retryAfterSeconds, 42);
    assert.equal(cooldown.body.error.message, Messages.errors.loginCooldown);
    assert.equal(cooldown.body.success, false);
  });

  it("uses the same body for a blocked account and a required password change code", () => {
    const blocked = mapException(new AccountBlockedError(), requestId);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, "ACCOUNT_UNAVAILABLE");
    assert.equal(blocked.body.error.message, Messages.errors.accountUnavailable);

    const change = mapException(new MustChangePasswordError(), requestId);
    assert.equal(change.body.error.code, "MUST_CHANGE_PASSWORD");
    assert.equal(change.body.error.message, Messages.errors.mustChangePassword);
  });

  it("turns validation messages into field details and hides unknown failures", () => {
    const validation = mapException(
      new BadRequestException(["email must be an email", "password must be longer"]),
      requestId,
    );
    assert.equal(validation.status, 400);
    assert.equal(validation.body.error.code, "VALIDATION_ERROR");
    assert.equal(validation.body.error.message, Messages.errors.validationFailed);
    assert.deepEqual(validation.body.error.details, [
      { field: "email", message: "email must be an email" },
      { field: "password", message: "password must be longer" },
    ]);

    const missing = mapException(new NotFoundException(), requestId);
    assert.equal(missing.body.error.code, "NOT_FOUND");
    assert.equal(missing.body.error.message, Messages.errors.notFound);

    const ready = mapException(new ServiceUnavailableException(Messages.errors.databaseUnavailable), requestId);
    assert.equal(ready.status, 503);
    assert.equal(ready.body.error.message, Messages.errors.databaseUnavailable);

    const leaked = mapException(new Error("password=secret select * from users"), requestId);
    assert.equal(leaked.status, 500);
    assert.equal(leaked.body.error.message, Messages.errors.internalError);
    assert.equal(JSON.stringify(leaked.body).includes("secret"), false);
  });

  it("maps business errors to 404, 409, and 400 with details", () => {
    const missing = mapException(new NotFoundError("Role"), requestId);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "NOT_FOUND");
    assert.equal(missing.body.error.message, Messages.errors.resourceNotFound("Role"));

    const conflict = mapException(new ConflictError("System roles cannot be deleted"), requestId);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, "CONFLICT");

    const invalid = mapException(new InvalidInputError([{ field: "departmentId", message: "departmentId does not match a department" }]), requestId);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "VALIDATION_ERROR");
    assert.equal(invalid.body.error.message, Messages.errors.validationFailed);
    assert.deepEqual(invalid.body.error.details, [{ field: "departmentId", message: "departmentId does not match a department" }]);
  });
});

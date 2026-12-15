// Purpose: Check failure and success envelopes.
// Boundary: No HTTP server and no database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequestException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { AccountBlockedError, InvalidCredentialsError, LoginCooldownError, MustChangePasswordError } from "../modules/auth/errors/auth.errors";
import { mapException, successBody } from "./api-response";
import { ConflictError, InvalidInputError, NotFoundError } from "./domain-errors";

const requestId = "req-test-1";

describe("api response", () => {
  it("wraps a success payload with the request id", () => {
    assert.deepEqual(successBody({ status: "ok" }, requestId), {
      success: true,
      requestId,
      data: { status: "ok" },
    });
  });

  it("maps credential and cooldown failures to stable codes", () => {
    const credentials = mapException(new InvalidCredentialsError(), requestId);
    assert.equal(credentials.status, 401);
    assert.equal(credentials.body.error.code, "INVALID_CREDENTIALS");

    const cooldown = mapException(new LoginCooldownError(42), requestId);
    assert.equal(cooldown.status, 429);
    assert.equal(cooldown.body.error.code, "LOGIN_COOLDOWN");
    assert.equal(cooldown.body.error.retryAfterSeconds, 42);
    assert.equal(cooldown.body.success, false);
  });

  it("uses the same body for a blocked account and a required password change code", () => {
    const blocked = mapException(new AccountBlockedError(), requestId);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, "ACCOUNT_UNAVAILABLE");
    assert.equal(blocked.body.error.message, "Account cannot sign in");

    const change = mapException(new MustChangePasswordError(), requestId);
    assert.equal(change.body.error.code, "MUST_CHANGE_PASSWORD");
  });

  it("turns validation messages into field details and hides unknown failures", () => {
    const validation = mapException(
      new BadRequestException(["email must be an email", "password must be longer"]),
      requestId,
    );
    assert.equal(validation.status, 400);
    assert.equal(validation.body.error.code, "VALIDATION_ERROR");
    assert.deepEqual(validation.body.error.details, [
      { field: "email", message: "email must be an email" },
      { field: "password", message: "password must be longer" },
    ]);

    const missing = mapException(new NotFoundException(), requestId);
    assert.equal(missing.body.error.code, "NOT_FOUND");
    assert.equal(missing.body.error.message, "Not found");

    const ready = mapException(new ServiceUnavailableException("Database unavailable"), requestId);
    assert.equal(ready.status, 503);
    assert.equal(ready.body.error.message, "Database unavailable");

    const leaked = mapException(new Error("password=secret select * from users"), requestId);
    assert.equal(leaked.status, 500);
    assert.equal(leaked.body.error.message, "Internal server error");
    assert.equal(JSON.stringify(leaked.body).includes("secret"), false);
  });

  it("maps business errors to 404, 409, and 400 with details", () => {
    const missing = mapException(new NotFoundError("Role"), requestId);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "NOT_FOUND");
    assert.equal(missing.body.error.message, "Role not found");

    const conflict = mapException(new ConflictError("System roles cannot be deleted"), requestId);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, "CONFLICT");

    const invalid = mapException(new InvalidInputError([{ field: "departmentId", message: "departmentId does not match a department" }]), requestId);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "VALIDATION_ERROR");
    assert.deepEqual(invalid.body.error.details, [{ field: "departmentId", message: "departmentId does not match a department" }]);
  });
});

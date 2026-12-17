// Purpose: Keep the client message catalog grouped and non-empty.
// Boundary: Checks keys and tone only. No HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Messages } from "./messages";

describe("Messages catalog", () => {
  it("exposes auth success strings for JSON routes and 204 local-fallback keys", () => {
    assert.equal(typeof Messages.auth.loginCodeSent, "string");
    assert.equal(typeof Messages.auth.sessionCreated, "string");
    assert.equal(typeof Messages.auth.sessionLoaded, "string");
    assert.equal(typeof Messages.auth.sessionRefreshed, "string");
    assert.equal(typeof Messages.auth.loggedOut, "string");
    assert.equal(typeof Messages.auth.passwordResetSent, "string");
    assert.equal(typeof Messages.auth.passwordResetDone, "string");
    assert.equal(typeof Messages.auth.passwordChanged, "string");
    assert.equal(typeof Messages.auth.deviceTrusted, "string");
    assert.equal(typeof Messages.auth.deviceRemoved, "string");
    assert.equal(typeof Messages.auth.trustedDevicesListed, "string");
    assert.match(Messages.auth.passwordResetSent, /reset code/i);
  });

  it("maps stable error codes to user-facing default text", () => {
    assert.equal(Messages.errors.invalidCredentials, "Invalid email or password");
    assert.equal(Messages.errors.accountUnavailable, "Account cannot sign in");
    assert.equal(Messages.errors.resourceNotFound("Role"), "Role not found");
    assert.equal(Messages.errors.internalError, "Internal server error");
  });

  it("exposes common create, update, and delete success strings", () => {
    assert.equal(Messages.common.created, "Creation successful.");
    assert.equal(Messages.common.recordAdded, "Record added successfully.");
    assert.equal(Messages.common.updated, "Updated successfully.");
    assert.equal(Messages.common.deleted, "Deletion successful.");
  });

  it("exposes the attendance marked success string", () => {
    assert.equal(Messages.attendance.marked, "Attendance marked successfully.");
    assert.equal(Messages.attendance.bulkMarked, "Attendance marked for the selected employees.");
  });
});

// Purpose: Name the business failures that any module's services and repositories throw.
// Boundary: No HTTP status here. The exception filter maps each class to 400, 403, 404, or 409.
import type { FieldError } from "./api-response";
import { Messages } from "./messages";

export class NotFoundError extends Error {
  constructor(resource: string) {
    super(Messages.errors.resourceNotFound(resource));
  }
}

export class ConflictError extends Error {}

// The caller is signed in but may not see or change this particular record.
export class PermissionDeniedError extends Error {}

export class InvalidInputError extends Error {
  constructor(readonly details: FieldError[]) {
    super(Messages.errors.validationFailed);
  }
}

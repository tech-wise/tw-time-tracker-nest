// Purpose: Map a thrown error to the JSON failure envelope and build success bodies.
// Boundary: Does not log. Unknown errors become INTERNAL_ERROR with no exception text.
import { HttpException, HttpStatus } from "@nestjs/common";
import { ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError } from "./domain-errors";
import { Messages } from "./messages";
import { AccountBlockedError, AccountInactiveError, ForbiddenError, InvalidCredentialsError, InvalidOtpError, LoginCooldownError, MustChangePasswordError, UnauthenticatedError } from "../modules/auth/errors/auth.errors";

export type FieldError = {
  field: string;
  message: string;
};

export type SuccessBody<T> = {
  success: true;
  requestId: string;
  message: string;
  data: T;
};

export type ErrorBody = {
  success: false;
  requestId: string;
  error: {
    code: string;
    message: string;
    details?: FieldError[];
    retryAfterSeconds?: number;
  };
};

type MappedError = {
  status: number;
  body: ErrorBody;
};

const CONTROLLER_RESULT = Symbol.for("tw.controllerResult");

export type ControllerResult<T> = {
  readonly [CONTROLLER_RESULT]: true;
  readonly message: string;
  readonly data: T;
};

// Marks a handler return so the envelope interceptor can attach the catalog message.
export function ok<T>(message: string, data: T): ControllerResult<T> {
  return { [CONTROLLER_RESULT]: true, message, data };
}

export function created<T>(message: string, data: T): ControllerResult<T> {
  return ok(message, data);
}

export function accepted<T>(message: string, data: T): ControllerResult<T> {
  return ok(message, data);
}

/** CRUD create/update/delete — always the shared catalog strings. */
export function crudCreated<T>(data: T): ControllerResult<T> {
  return created(Messages.common.created, data);
}

export function recordAdded<T>(data: T): ControllerResult<T> {
  return created(Messages.common.recordAdded, data);
}

export function crudUpdated<T>(data: T): ControllerResult<T> {
  return ok(Messages.common.updated, data);
}

export function crudDeleted(): ControllerResult<Record<string, never>> {
  return ok(Messages.common.deleted, {});
}

export function isControllerResult(value: unknown): value is ControllerResult<unknown> {
  return typeof value === "object" && value !== null && CONTROLLER_RESULT in value;
}

export function successBody<T>(data: T, requestId: string, message: string): SuccessBody<T> {
  return { success: true, requestId, message, data };
}

export function mapException(exception: unknown, requestId: string): MappedError {
  if (exception instanceof InvalidCredentialsError) {
    return error(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", Messages.errors.invalidCredentials, requestId);
  }
  if (exception instanceof InvalidOtpError) {
    return error(HttpStatus.UNAUTHORIZED, "INVALID_CODE", Messages.errors.invalidCode, requestId);
  }
  if (exception instanceof UnauthenticatedError) {
    return error(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", Messages.errors.unauthenticated, requestId);
  }
  if (exception instanceof LoginCooldownError) {
    return error(HttpStatus.TOO_MANY_REQUESTS, "LOGIN_COOLDOWN", Messages.errors.loginCooldown, requestId, {
      retryAfterSeconds: exception.retryAfterSeconds,
    });
  }
  // One message for both, so a caller cannot tell a blocked account from an inactive one.
  if (exception instanceof AccountInactiveError || exception instanceof AccountBlockedError) {
    return error(HttpStatus.FORBIDDEN, "ACCOUNT_UNAVAILABLE", Messages.errors.accountUnavailable, requestId);
  }
  if (exception instanceof MustChangePasswordError) {
    return error(HttpStatus.FORBIDDEN, "MUST_CHANGE_PASSWORD", Messages.errors.mustChangePassword, requestId);
  }
  if (exception instanceof ForbiddenError) {
    return error(HttpStatus.FORBIDDEN, "FORBIDDEN", Messages.errors.forbidden, requestId);
  }
  if (exception instanceof PermissionDeniedError) {
    return error(HttpStatus.FORBIDDEN, "FORBIDDEN", exception.message || Messages.errors.forbidden, requestId);
  }
  if (exception instanceof NotFoundError) {
    return error(HttpStatus.NOT_FOUND, "NOT_FOUND", exception.message, requestId);
  }
  if (exception instanceof ConflictError) {
    return error(HttpStatus.CONFLICT, "CONFLICT", exception.message || Messages.errors.conflict, requestId);
  }
  if (exception instanceof InvalidInputError) {
    return error(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", Messages.errors.validationFailed, requestId, { details: exception.details });
  }
  if (exception instanceof HttpException) {
    return mapHttpException(exception, requestId);
  }
  return error(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", Messages.errors.internalError, requestId);
}

function mapHttpException(exception: HttpException, requestId: string): MappedError {
  const status = exception.getStatus();
  const messages = exceptionMessages(exception.getResponse());
  if (status === HttpStatus.BAD_REQUEST) {
    return error(status, "VALIDATION_ERROR", Messages.errors.validationFailed, requestId, {
      details: messages.map(fieldError),
    });
  }
  if (status >= HttpStatus.INTERNAL_SERVER_ERROR && status !== HttpStatus.SERVICE_UNAVAILABLE) {
    return error(status, "INTERNAL_ERROR", Messages.errors.internalError, requestId);
  }
  const known = knownStatus(status);
  const message = clientMessage(messages) ?? known.message;
  return error(status, known.code, message, requestId);
}

function knownStatus(status: number): { code: string; message: string } {
  switch (status) {
    case HttpStatus.UNAUTHORIZED:
      return { code: "UNAUTHENTICATED", message: Messages.errors.unauthenticated };
    case HttpStatus.FORBIDDEN:
      return { code: "FORBIDDEN", message: Messages.errors.forbidden };
    case HttpStatus.NOT_FOUND:
      return { code: "NOT_FOUND", message: Messages.errors.notFound };
    case HttpStatus.CONFLICT:
      return { code: "CONFLICT", message: Messages.errors.conflict };
    case HttpStatus.TOO_MANY_REQUESTS:
      return { code: "RATE_LIMITED", message: Messages.errors.rateLimited };
    case HttpStatus.SERVICE_UNAVAILABLE:
      return { code: "SERVICE_UNAVAILABLE", message: Messages.errors.serviceUnavailable };
    default:
      return { code: "REQUEST_ERROR", message: Messages.errors.requestFailed };
  }
}

function clientMessage(messages: string[]): string | undefined {
  const only = messages.length === 1 ? messages[0] : undefined;
  if (!only || only.startsWith("Cannot ") || only.startsWith("ThrottlerException") || NEST_STOCK_MESSAGES.has(only)) {
    return undefined;
  }
  return only;
}

const NEST_STOCK_MESSAGES = new Set([
  "Bad Request",
  "Unauthorized",
  "Forbidden",
  "Not Found",
  "Conflict",
  "Too Many Requests",
  "Internal Server Error",
  "Service Unavailable",
]);

function exceptionMessages(response: string | object): string[] {
  if (typeof response === "string") {
    return [response];
  }
  if ("message" in response) {
    const message = response.message;
    if (typeof message === "string") {
      return [message];
    }
    if (Array.isArray(message)) {
      return message.filter((item): item is string => typeof item === "string");
    }
  }
  return [];
}

function fieldError(message: string): FieldError {
  const field = message.split(" ")[0] ?? "request";
  return { field, message };
}

function error(
  status: number,
  code: string,
  message: string,
  requestId: string,
  extra?: { details?: FieldError[]; retryAfterSeconds?: number },
): MappedError {
  return {
    status,
    body: {
      success: false,
      requestId,
      error: {
        code,
        message,
        ...(extra?.details && extra.details.length > 0 ? { details: extra.details } : {}),
        ...(extra?.retryAfterSeconds !== undefined ? { retryAfterSeconds: extra.retryAfterSeconds } : {}),
      },
    },
  };
}

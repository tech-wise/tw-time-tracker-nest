// Purpose: Name the failures auth services throw.
// Boundary: No HTTP status here. Inactive and blocked share one message so callers cannot tell them apart.
import { Messages } from "../../../common/messages";

export class InvalidCredentialsError extends Error {
  constructor() {
    super(Messages.errors.invalidCredentials);
  }
}

export class AccountInactiveError extends Error {
  constructor() {
    super(Messages.errors.accountUnavailable);
  }
}

export class AccountBlockedError extends Error {
  constructor() {
    super(Messages.errors.accountUnavailable);
  }
}

export class LoginCooldownError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super(Messages.errors.loginCooldown);
  }
}

export class InvalidOtpError extends Error {
  constructor() {
    super(Messages.errors.invalidCode);
  }
}

export class UnauthenticatedError extends Error {
  constructor() {
    super(Messages.errors.unauthenticated);
  }
}

export class MustChangePasswordError extends Error {
  constructor() {
    super(Messages.errors.mustChangePassword);
  }
}

export class ForbiddenError extends Error {
  constructor() {
    super(Messages.errors.forbidden);
  }
}

// Purpose: Name the failures auth services throw.
// Boundary: No HTTP status here. Inactive and blocked share one message so callers cannot tell them apart.
export class InvalidCredentialsError extends Error {
  constructor() {
    super("Invalid email or password");
  }
}

export class AccountInactiveError extends Error {
  constructor() {
    super("Account cannot sign in");
  }
}

export class AccountBlockedError extends Error {
  constructor() {
    super("Account cannot sign in");
  }
}

export class LoginCooldownError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Too many attempts. Try again later.");
  }
}

export class InvalidOtpError extends Error {
  constructor() {
    super("Invalid code");
  }
}

export class UnauthenticatedError extends Error {
  constructor() {
    super("Authentication required");
  }
}

export class MustChangePasswordError extends Error {
  constructor() {
    super("Password change required");
  }
}

export class ForbiddenError extends Error {
  constructor() {
    super("Forbidden");
  }
}

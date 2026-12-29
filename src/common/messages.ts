// Purpose: Hold every client-facing success and error string the API returns.
// Boundary: Controllers and mappers import keys from here. Route status codes stay elsewhere.

export const Messages = {
  auth: {
    loginCodeSent: "We sent a sign-in code to your email.",
    sessionCreated: "You are signed in.",
    sessionLoaded: "Your session is active.",
    sessionRefreshed: "Your session was refreshed.",
    loggedOut: "You are signed out.",
    passwordResetSent: "If an account exists for that email, a reset code has been sent.",
    passwordResetDone: "Your password was updated. Sign in again.",
    passwordChanged: "Your password was updated.",
    deviceTrusted: "This device is now trusted.",
    deviceRemoved: "The trusted device was removed.",
    trustedDevicesListed: "Trusted devices loaded.",
  },
  health: {
    live: "The service is up.",
    ready: "The service is ready.",
  },
  common: {
    completed: "Request completed.",
    created: "Creation successful.",
    recordAdded: "Record added successfully.",
    updated: "Updated successfully.",
    deleted: "Deletion successful.",
  },
  attendance: {
    marked: "Attendance marked successfully.",
    bulkMarked: "Attendance marked for the selected employees.",
    commentAuthorOnly: "Only an administrator or the CEO can add a comment.",
    ownCommentDeleteExpired: "You can delete your comment only within 24 hours.",
  },
  errors: {
    invalidCredentials: "Invalid email or password",
    invalidCode: "Invalid code",
    unauthenticated: "Authentication required",
    loginCooldown: "Too many attempts. Try again later.",
    accountUnavailable: "Account cannot sign in",
    mustChangePassword: "Password change required",
    forbidden: "Forbidden",
    notFound: "Not found",
    conflict: "Conflict",
    validationFailed: "Request validation failed",
    rateLimited: "Too many requests",
    serviceUnavailable: "Service unavailable",
    requestFailed: "Request failed",
    internalError: "Internal server error",
    databaseUnavailable: "Database unavailable",
    resourceNotFound: (resource: string) => `${resource} not found`,
  },
} as const;

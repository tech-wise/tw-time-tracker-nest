// Purpose: Set and clear the session cookies and shape the sign-in responses.
// Boundary: Writes to the response only. Reading cookies and request details lives in guards/request.ts.
import type { Response } from "express";
import { accepted, created, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { IssuedSession, OneTimePasswordView, PendingSignIn, SessionTokens, SessionView } from "../types";

export class CookieSettings {
  constructor(readonly secure: boolean) {}
}

/** tw_device_id outlives a single trust window so account-switch re-trust upserts the same browser. */
export const BROWSER_DEVICE_ID_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
/** tw_device vault slides with device trust (30 days). */
export const DEVICE_VAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function sessionCookieBase(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const };
}

export function setBrowserDeviceIdCookie(res: Response, deviceId: string, secure: boolean): void {
  res.cookie("tw_device_id", deviceId, {
    ...sessionCookieBase(secure),
    path: "/",
    maxAge: BROWSER_DEVICE_ID_MAX_AGE_MS,
  });
}

export function setSessionCookies(res: Response, tokens: SessionTokens & Pick<IssuedSession, "deviceToken" | "deviceId">, secure: boolean): void {
  const base = sessionCookieBase(secure);
  res.cookie("tw_access", tokens.accessToken, { ...base, path: "/", maxAge: 15 * 60 * 1000 });
  // Refresh and device cookies use path / so every client, Postman included, sends them to /api/v1 calls. Login needs the device cookie, and refresh and logout need the refresh cookie.
  res.cookie("tw_refresh", tokens.refreshToken, {
    ...base,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  if (tokens.deviceId) {
    setBrowserDeviceIdCookie(res, tokens.deviceId, secure);
  }
  if (tokens.deviceToken) {
    res.cookie("tw_device", tokens.deviceToken, {
      ...base,
      path: "/",
      maxAge: DEVICE_VAULT_MAX_AGE_MS,
    });
  }
}

// 202 with Location pointing at the login code. Always stamps tw_device_id for a stable browser binding.
export function acceptedSignIn(
  res: Response,
  oneTimePassword: OneTimePasswordView,
  secure: boolean,
  deviceId: string,
): ControllerResult<PendingSignIn> {
  setBrowserDeviceIdCookie(res, deviceId, secure);
  res.status(202);
  res.setHeader("Location", `/api/v1/login/otp/${oneTimePassword.id}`);
  return accepted(Messages.auth.loginCodeSent, { oneTimePassword });
}

// 201 with the session cookies and Location pointing at the session.
export function createdSession(res: Response, session: SessionView, tokens: IssuedSession, secure: boolean): ControllerResult<SessionView> {
  setSessionCookies(res, tokens, secure);
  res.status(201);
  res.setHeader("Location", "/api/v1/session");
  return created(Messages.auth.sessionCreated, session);
}

// Same path, httpOnly, sameSite, and secure values as when the cookies were set, so browsers and Postman match and delete them.
// tw_device and tw_device_id stay: browser trust ends only by revoking the device (or clearing cookies).
export function clearSessionCookies(res: Response, secure: boolean): void {
  const base = sessionCookieBase(secure);
  res.clearCookie("tw_access", { ...base, path: "/" });
  res.clearCookie("tw_refresh", { ...base, path: "/" });
}

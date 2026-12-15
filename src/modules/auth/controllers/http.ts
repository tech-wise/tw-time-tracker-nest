// Purpose: Set and clear the session cookies and shape the sign-in responses.
// Boundary: Writes to the response only. Reading cookies and request details lives in guards/request.ts.
import type { Response } from "express";
import { accepted, created, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { IssuedSession, OneTimePasswordView, PendingSignIn, SessionTokens, SessionView } from "../types";

export class CookieSettings {
  constructor(readonly secure: boolean) {}
}

function sessionCookieBase(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const };
}

export function setSessionCookies(res: Response, tokens: SessionTokens & Pick<IssuedSession, "deviceToken">, secure: boolean): void {
  const base = sessionCookieBase(secure);
  res.cookie("tw_access", tokens.accessToken, { ...base, path: "/", maxAge: 15 * 60 * 1000 });
  // Refresh and device cookies use path / so every client, Postman included, sends them to /api/v1 calls. Login needs the device cookie, and refresh and logout need the refresh cookie.
  res.cookie("tw_refresh", tokens.refreshToken, {
    ...base,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  if (tokens.deviceToken) {
    res.cookie("tw_device", tokens.deviceToken, {
      ...base,
      path: "/",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}

// 202 with Location pointing at the login code.
export function acceptedSignIn(res: Response, oneTimePassword: OneTimePasswordView): ControllerResult<PendingSignIn> {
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

// Same path, httpOnly, sameSite, and secure values as when the cookies were set, so browsers and Postman match and delete them. tw_device stays: it is the browser's proof of trust and ends only by revoking the device.
export function clearSessionCookies(res: Response, secure: boolean): void {
  const base = sessionCookieBase(secure);
  res.clearCookie("tw_access", { ...base, path: "/" });
  res.clearCookie("tw_refresh", { ...base, path: "/" });
}

// Purpose: Set cookies and decide whether a request may enter a route.
// Boundary: Permissions are loaded from the database, not the token. An access token works only while its refresh family is live.
import { CanActivate, ExecutionContext, Injectable, SetMetadata } from "@nestjs/common";
import type { Request, Response } from "express";
import { currentRequestId } from "../../../common/request-context";
import { AuthRepository } from "../domain/auth.repository";
import { ForbiddenError, MustChangePasswordError, UnauthenticatedError } from "../domain/auth.errors";
import { OneTimePasswordView, RequestMeta, SessionView } from "../domain/auth.types";
import { AuthCrypto, Clock } from "../domain/ports";

export class CookieSettings {
  constructor(readonly secure: boolean) {}
}

export const IS_PUBLIC = "auth:public";
export const PERMISSIONS = "auth:permissions";
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
export const RequirePermissions = (...permissions: string[]): MethodDecorator => SetMetadata(PERMISSIONS, permissions);

// While mustChangePassword is set, every other route is refused.
const PASSWORD_CHANGE_PATHS = new Set([
  "/api/v1/session",
  "/api/v1/session/refresh",
  "/api/v1/users/current/password",
]);

export function requestMeta(req: Request): RequestMeta {
  const agent = req.header("user-agent");
  return {
    ipAddress: req.ip ?? null,
    userAgent: agent ? agent.slice(0, 512) : null,
    requestId: currentRequestId(),
  };
}

export function readCookie(req: Request, name: string): string | undefined {
  const value = req.cookies?.[name];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function sessionCookieBase(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const };
}

export function setSessionCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string; deviceToken?: string },
  secure: boolean,
): void {
  const base = sessionCookieBase(secure);
  res.cookie("tw_access", tokens.accessToken, { ...base, path: "/", maxAge: 15 * 60 * 1000 });
  // Refresh and device cookies travel with /api/v1 calls. Login needs the device cookie, and refresh and logout need the refresh cookie.
  res.cookie("tw_refresh", tokens.refreshToken, {
    ...base,
    path: "/api/v1",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  if (tokens.deviceToken) {
    res.cookie("tw_device", tokens.deviceToken, {
      ...base,
      path: "/api/v1",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}

export function acceptedSignIn(res: Response, oneTimePassword: OneTimePasswordView): { oneTimePassword: OneTimePasswordView } {
  res.status(202);
  res.setHeader("Location", `/api/v1/login/otp/${oneTimePassword.id}`);
  return { oneTimePassword };
}

export function createdSession(res: Response, session: SessionView, tokens: { accessToken: string; refreshToken: string; deviceToken?: string }, secure: boolean): SessionView {
  setSessionCookies(res, tokens, secure);
  res.status(201);
  res.setHeader("Location", "/api/v1/session");
  return session;
}

// Same path, httpOnly, sameSite, and secure values as when the cookies were set, so browsers and Postman match and delete them. tw_device stays: it is the browser's proof of trust and ends only by revoking the device.
export function clearSessionCookies(res: Response, secure: boolean): void {
  const base = sessionCookieBase(secure);
  res.clearCookie("tw_access", { ...base, path: "/" });
  res.clearCookie("tw_refresh", { ...base, path: "/api/v1" });
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly crypto: AuthCrypto,
    private readonly repository: AuthRepository,
    private readonly clock: Clock,
  ) {}

  // Public routes skip this guard. Everyone else must have a live access token.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (routeIsPublic(context)) {
      return true;
    }
    const request = authenticatedRequest(context);
    const session = await this.sessionFromAccessToken(request);
    this.rejectIfPasswordChangeRequired(session, request);
    request.auth = session;
    return true;
  }

  // The access token carries the user id and the refresh family id. Logout, block, and password changes revoke that family, so a signed token alone is not enough. Role and permissions are loaded here, not trusted from the token.
  private async sessionFromAccessToken(request: Request): Promise<SessionView> {
    const token = accessTokenFrom(request);
    const payload = token ? this.crypto.readAccessToken(token) : null;
    if (!payload) {
      throw new UnauthenticatedError();
    }
    if (!(await this.repository.sessionIsLive(payload.sessionId, payload.userId, this.clock.now()))) {
      throw new UnauthenticatedError();
    }
    if (!(await this.repository.userCanUseSession(payload.userId))) {
      throw new UnauthenticatedError();
    }
    return this.repository.findProfile(payload.userId);
  }

  // Only the three password-change paths stay open while the flag is set.
  private rejectIfPasswordChangeRequired(session: SessionView, request: Request): void {
    const path = request.originalUrl.split("?")[0] ?? "";
    if (session.mustChangePassword && !PASSWORD_CHANGE_PATHS.has(path)) {
      throw new MustChangePasswordError();
    }
  }
}

@Injectable()
export class PermissionGuard implements CanActivate {
  // No required permissions means any signed-in user, including a role that holds none.
  canActivate(context: ExecutionContext): boolean {
    if (handlerIsPublic(context)) {
      return true;
    }
    const required = requiredPermissions(context);
    if (required.length === 0 || this.holdsEvery(context, required)) {
      return true;
    }
    throw new ForbiddenError();
  }

  private holdsEvery(context: ExecutionContext, required: string[]): boolean {
    const request = authenticatedRequest(context);
    const held = new Set(request.auth?.user.permissions.map((permission) => permission.slug) ?? []);
    return required.every((permission) => held.has(permission));
  }
}

function handlerIsPublic(context: ExecutionContext): boolean {
  return Reflect.getMetadata(IS_PUBLIC, context.getHandler()) === true;
}

function routeIsPublic(context: ExecutionContext): boolean {
  return handlerIsPublic(context) || Reflect.getMetadata(IS_PUBLIC, context.getClass()) === true;
}

function requiredPermissions(context: ExecutionContext): string[] {
  const required = Reflect.getMetadata(PERMISSIONS, context.getHandler()) as string[] | undefined;
  return required ?? [];
}

function authenticatedRequest(context: ExecutionContext): Request & { auth?: SessionView } {
  return context.switchToHttp().getRequest<Request & { auth?: SessionView }>();
}

// The cookie wins. The Authorization: Bearer header is the fallback and goes through the same session check.
export function accessTokenFrom(request: Request): string | undefined {
  const bearer = request.header("authorization");
  return readCookie(request, "tw_access") ?? (bearer?.startsWith("Bearer ") ? bearer.slice(7) : undefined);
}

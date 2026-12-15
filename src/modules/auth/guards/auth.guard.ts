// Purpose: Decide whether a request may enter a route.
// Boundary: Permissions are loaded from the database, not the token. An access token works only while its refresh family is live.
import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { AuthCrypto, Clock } from "../adapters/ports";
import { ForbiddenError, MustChangePasswordError, UnauthenticatedError } from "../errors/auth.errors";
import { AuthRepository } from "../repositories/auth.repository";
import { SessionView } from "../types";
import { IS_PUBLIC, PERMISSIONS } from "./auth.decorators";
import { accessTokenFrom } from "./request";

// While mustChangePassword is set, every other route is refused.
const PASSWORD_CHANGE_PATHS = new Set([
  "/api/v1/session",
  "/api/v1/session/refresh",
  "/api/v1/users/current/password",
]);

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

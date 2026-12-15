// Purpose: Map auth routes to one service call each.
// Boundary: Sets status codes and cookies. Does not apply lockout or hash tokens.
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, Res } from "@nestjs/common";
import { ApiCookieAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { LoginService } from "../services/login.service";
import { OtpService } from "../services/otp.service";
import { PasswordService } from "../services/password.service";
import { SessionService } from "../services/session.service";
import { PendingSignIn, SessionView, TrustedDeviceView } from "../types";
import { CreatePasswordResetDto, CreateSessionDto, ReplacePasswordDto, VerifyOneTimePasswordDto, VerifyPasswordResetDto } from "../dto/auth.dto";
import { deviceLabelFromUserAgent } from "../services/device-label";
import { CookieSettings, acceptedSignIn, clearSessionCookies, createdSession, setSessionCookies } from "./http";
import { Public } from "../guards/auth.decorators";
import { AuthenticatedRequest, accessTokenFrom, readCookie, requestMeta } from "../guards/request";
import { PendingSignInResponse, SessionResponse, TrustedDeviceResponse } from "../dto/auth.responses";

@ApiTags("login")
@Controller("login")
export class SessionsController {
  constructor(
    private readonly login: LoginService,
    private readonly cookies: CookieSettings,
  ) {}

  @Post()
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Log in with email and password" })
  @ApiDataResponse(201, SessionResponse, "A valid tw_device cookie skips the code. Sets tw_access and tw_refresh and renews tw_device for 30 days. data is the session.")
  @ApiDataResponse(202, PendingSignInResponse, "Password accepted and no valid tw_device cookie was sent. A login code was emailed. Location points at that code.")
  @ApiErrorResponses([
    { status: 400, description: "Email or password failed validation." },
    { status: 401, description: "Unknown email or wrong password. The response is the same for both." },
    { status: 403, description: "The account is inactive or blocked." },
    { status: 429, description: "The account is cooling down, or the route rate limit was hit. A cooldown includes error.retryAfterSeconds." },
  ])
  // 201 and session cookies when the device is trusted. Otherwise 202 and the code id.
  async create(
    @Body() body: CreateSessionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ControllerResult<SessionView | PendingSignIn>> {
    const deviceToken = readCookie(req, "tw_device");
    const result = await this.login.login({
      email: body.email,
      password: body.password,
      deviceToken: deviceToken ?? null,
      meta: requestMeta(req),
    });
    if (result.kind === "otp_required") {
      return acceptedSignIn(res, result.oneTimePassword);
    }
    // A session here means the device matched, so the cookie is re-sent to renew its 30 days along with the database expiry.
    return createdSession(res, result.session, { ...result, deviceToken }, this.cookies.secure);
  }
}

@ApiTags("session")
@ApiCookieAuth("tw_access")
@Controller("session")
export class SessionController {
  constructor(private readonly sessions: SessionService) {}

  @Get()
  @ApiOperation({ summary: "Read the current session, role, and permissions" })
  @ApiDataResponse(200, SessionResponse, "The logged-in user. Allowed while a password change is still required.")
  @ApiErrorResponses([{ status: 401, description: "The access cookie is missing or expired, the session was logged out, or the account cannot use a session." }])
  // Returns the session the guard already loaded. Does not query again.
  current(@Req() req: AuthenticatedRequest): ControllerResult<SessionView> {
    return ok(Messages.auth.sessionLoaded, req.auth);
  }
}

@ApiTags("session")
@Controller("session")
export class SessionRefreshController {
  constructor(
    private readonly sessions: SessionService,
    private readonly cookies: CookieSettings,
  ) {}

  @Post("refresh")
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Rotate the refresh cookie and issue a new access cookie" })
  @ApiEmptyDataResponse(200, "tw_access and tw_refresh replaced. data is an empty object.")
  @ApiErrorResponses([
    { status: 401, description: "The refresh cookie is missing, expired, already used, or the account cannot log in. Reuse revokes the token family." },
    { status: 429, description: "Too many requests." },
  ])
  // 200 with a catalog message. Uses the refresh cookie, not the access token. Tokens travel only in Set-Cookie.
  async rotate(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<ControllerResult<Record<string, never>>> {
    const tokens = await this.sessions.refresh(readCookie(req, "tw_refresh"), requestMeta(req));
    setSessionCookies(res, tokens, this.cookies.secure);
    return ok(Messages.auth.sessionRefreshed, {});
  }
}

@ApiTags("logout")
@Controller("logout")
export class LogoutController {
  constructor(
    private readonly sessions: SessionService,
    private readonly cookies: CookieSettings,
  ) {}

  @Post()
  @Public()
  @HttpCode(204)
  @ApiOperation({ summary: "Log out and end the whole session" })
  @ApiNoContentResponse({
    description:
      "Every refresh token in the session is revoked, so the access token stops working at once, and tw_access and tw_refresh are cleared. tw_device stays, so a trusted device keeps skipping the code. Missing or stale cookies still return 204. HTTP 204 has no body; the client treats 204 as success. Messages.auth.loggedOut exists for a local UI fallback only.",
  })
  @ApiErrorResponses([
    { status: 429, description: "Too many requests." },
  ])
  // 204 with no body. Clears tw_access and tw_refresh, never tw_device, even when the refresh cookie is missing, stale, or already revoked.
  async remove(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.logout(readCookie(req, "tw_refresh"), accessTokenFrom(req), requestMeta(req));
    clearSessionCookies(res, this.cookies.secure);
  }
}

@ApiTags("login")
@Controller("login/otp")
export class OneTimePasswordsController {
  constructor(
    private readonly otps: OtpService,
    private readonly cookies: CookieSettings,
  ) {}

  @Post(":id")
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Check a login code and open a session" })
  @ApiDataResponse(201, SessionResponse, "Code accepted. Sets tw_access and tw_refresh. trustDevice also sets tw_device for 30 days.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, or the body failed validation." },
    { status: 401, description: "The code is wrong, expired, or already used. Five wrong attempts cancel it." },
    { status: 429, description: "Too many requests." },
  ])
  // 201 and session cookies. trustDevice also sets tw_device, labelled from the User-Agent header.
  async verify(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VerifyOneTimePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ControllerResult<SessionView>> {
    const result = await this.otps.verify({
      oneTimePasswordId: id,
      code: body.code,
      trustDevice: body.trustDevice ?? false,
      deviceLabel: deviceLabelFromUserAgent(req.headers["user-agent"]),
      meta: requestMeta(req),
    });
    return createdSession(res, result.session, result, this.cookies.secure);
  }
}

@ApiTags("password-resets")
@Controller("password-resets")
export class PasswordResetsController {
  constructor(private readonly passwords: PasswordService) {}

  @Post()
  @Public()
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Email a password reset code" })
  @ApiEmptyDataResponse(202, "Always the same top-level message, whether or not the email belongs to an active account. data is an empty object.")
  @ApiErrorResponses([
    { status: 400, description: "Email failed validation." },
    { status: 429, description: "Too many requests." },
  ])
  // 202. The body does not say whether the email belongs to an account.
  async request(@Body() body: CreatePasswordResetDto, @Req() req: Request): Promise<ControllerResult<Record<string, never>>> {
    await this.passwords.requestReset(body.email, requestMeta(req));
    return ok(Messages.auth.passwordResetSent, {});
  }

  @Post("verifications")
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Check a reset code and store a new password" })
  @ApiEmptyDataResponse(200, "Password replaced. Refresh tokens and trusted devices for that account are revoked. data is an empty object.")
  @ApiErrorResponses([
    { status: 400, description: "The body failed validation. password and confirmPassword must match. A new password needs 12–128 characters with upper, lower, digit, and symbol." },
    { status: 401, description: "The code is wrong, expired, or the account cannot reset. Five wrong attempts cancel it." },
    { status: 429, description: "Too many requests." },
  ])
  // 200 with a catalog message. Does not open a session.
  async confirm(@Body() body: VerifyPasswordResetDto, @Req() req: Request): Promise<ControllerResult<Record<string, never>>> {
    await this.passwords.confirmReset({
      email: body.email,
      code: body.code,
      password: body.password,
      meta: requestMeta(req),
    });
    return ok(Messages.auth.passwordResetDone, {});
  }
}

@ApiTags("users")
@ApiCookieAuth("tw_access")
@Controller("users")
export class CurrentPasswordController {
  constructor(
    private readonly passwords: PasswordService,
    private readonly cookies: CookieSettings,
  ) {}

  @Put("current/password")
  @HttpCode(200)
  @ApiOperation({ summary: "Replace the current user's password" })
  @ApiEmptyDataResponse(200, "Password replaced and mustChangePassword cleared. New tw_access and tw_refresh cookies are set. data is an empty object.")
  @ApiErrorResponses([
    { status: 400, description: "The new password is not strong enough, or the body failed validation." },
    { status: 401, description: "The access cookie is missing, or the current password is wrong." },
    { status: 429, description: "Too many requests." },
  ])
  // 200 with a catalog message and a new cookie pair. Allowed while mustChangePassword is set.
  async replace(
    @Body() body: ReplacePasswordDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ControllerResult<Record<string, never>>> {
    const tokens = await this.passwords.change({
      userId: req.auth.user.id,
      currentPassword: body.currentPassword,
      password: body.password,
      meta: requestMeta(req),
    });
    setSessionCookies(res, tokens, this.cookies.secure);
    return ok(Messages.auth.passwordChanged, {});
  }
}

@ApiTags("trusted-devices")
@ApiCookieAuth("tw_access")
@Controller("trusted-devices")
export class TrustedDevicesController {
  constructor(private readonly sessions: SessionService) {}

  @Get()
  @ApiOperation({ summary: "List the current user's trusted devices" })
  @ApiDataListResponse(200, TrustedDeviceResponse, "Devices that can skip the login code. Token values are not included.")
  @ApiErrorResponses([
    { status: 401, description: "The access cookie is missing or expired." },
    { status: 403, description: "A password change is required before this route can be used." },
  ])
  // No token hashes in the list.
  async list(@Req() req: AuthenticatedRequest): Promise<ControllerResult<TrustedDeviceView[]>> {
    return ok(Messages.auth.trustedDevicesListed, await this.sessions.listDevices(req.auth.user.id));
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({ summary: "Revoke one trusted device" })
  @ApiNoContentResponse({
    description:
      "The device is revoked. An unknown id still returns 204. HTTP 204 has no body; the client treats 204 as success. Messages.auth.deviceRemoved exists for a local UI fallback only.",
  })
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID." },
    { status: 401, description: "The access cookie is missing or expired." },
    { status: 403, description: "A password change is required before this route can be used." },
  ])
  // 204 with no body when the device is already gone.
  remove(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<void> {
    return this.sessions.revokeDevice(req.auth.user.id, id, requestMeta(req));
  }
}

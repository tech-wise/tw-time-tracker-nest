// Purpose: Replace the signed-in user's password from account settings.
// Boundary: Users module owns the route; PasswordService and cookies come from AuthModule.
import { Body, Controller, HttpCode, Put, Req, Res } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { ok, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { ReplacePasswordDto } from "../../auth/dto/auth.dto";
import { CookieSettings, setSessionCookies } from "../../auth/controllers/http";
import { AuthenticatedRequest, requestMeta } from "../../auth/guards/request";
import { PasswordService } from "../../auth/services/password.service";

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

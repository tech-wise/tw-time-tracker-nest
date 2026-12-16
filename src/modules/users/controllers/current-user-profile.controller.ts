// Purpose: Account-settings profile routes for the signed-in user (avatar).
// Boundary: Lives in the users module. Resolves profile via the linked employee. Create-time avatar on POST /employees stays optional for admins.
import { Controller, Delete, Get, Put, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { crudUpdated, ok, type ControllerResult } from "../../../common/api-response";
import { InvalidInputError } from "../../../common/domain-errors";
import { Messages } from "../../../common/messages";
import { ApiDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { EMPLOYEES_RULES } from "../../../config/employees.rules";
import { AuthenticatedRequest } from "../../auth/guards/request";
import { EmployeeResponse } from "../../employees/dto/employees.responses";
import { AvatarFile, EmployeeView } from "../../employees/types";
import { UsersService } from "../services/users.service";

const avatarUpload = FileInterceptor("avatar", {
  storage: memoryStorage(),
  limits: { fileSize: EMPLOYEES_RULES.avatarMaxBytes },
});

function toAvatarFile(file: Express.Multer.File | undefined): AvatarFile {
  if (!file) {
    throw new InvalidInputError([{ field: "avatar", message: "avatar file is required" }]);
  }
  return { buffer: file.buffer, mimeType: file.mimetype };
}

@ApiTags("users")
@ApiCookieAuth("tw_access")
@Controller("users")
export class CurrentUserProfileController {
  constructor(private readonly users: UsersService) {}

  @Get("current/profile")
  @ApiOperation({ summary: "Read the signed-in user's profile (linked employee)" })
  @ApiDataResponse(200, EmployeeResponse, "Every user has an employee row. avatarUrl is set when a profile image exists.")
  @ApiErrorResponses([
    { status: 401, description: "The access cookie is missing or expired." },
    { status: 403, description: "A password change is required first." },
    { status: 404, description: "No employee is linked to this login." },
  ])
  async getProfile(@Req() req: AuthenticatedRequest): Promise<ControllerResult<EmployeeView>> {
    return ok(Messages.common.completed, await this.users.getOwnProfile(req.auth.user.id));
  }

  @Get("current/avatar")
  @ApiOperation({ summary: "Download the signed-in user's profile avatar" })
  @ApiProduces("image/jpeg", "image/png", "image/webp")
  @ApiErrorResponses([
    { status: 401, description: "The access cookie is missing or expired." },
    { status: 403, description: "A password change is required first." },
    { status: 404, description: "No employee is linked to this login, or no avatar is stored." },
  ])
  async getAvatar(@Req() req: AuthenticatedRequest, @Res({ passthrough: false }) res: Response): Promise<void> {
    const file = await this.users.readOwnAvatar(req.auth.user.id);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(file.buffer);
  }

  @Put("current/avatar")
  @UseInterceptors(avatarUpload)
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["avatar"],
      properties: {
        avatar: { type: "string", format: "binary", description: "JPEG, PNG, or WebP. Max 2MB." },
      },
    },
  })
  @ApiOperation({ summary: "Upload or replace the signed-in user's profile avatar" })
  @ApiDataResponse(200, EmployeeResponse, "The linked employee with avatarUrl set.")
  @ApiErrorResponses([
    { status: 400, description: "avatar is missing or is not an allowed image." },
    { status: 401, description: "The access cookie is missing or expired." },
    { status: 403, description: "A password change is required first." },
    { status: 404, description: "No employee is linked to this login." },
  ])
  async putAvatar(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<ControllerResult<EmployeeView>> {
    return crudUpdated(await this.users.updateOwnAvatar(req.auth.user.id, toAvatarFile(file)));
  }

  @Delete("current/avatar")
  @ApiOperation({ summary: "Remove the signed-in user's profile avatar" })
  @ApiDataResponse(200, EmployeeResponse, "The linked employee with avatarUrl null.")
  @ApiErrorResponses([
    { status: 401, description: "The access cookie is missing or expired." },
    { status: 403, description: "A password change is required first." },
    { status: 404, description: "No employee is linked to this login." },
  ])
  async deleteAvatar(@Req() req: AuthenticatedRequest): Promise<ControllerResult<EmployeeView>> {
    return crudUpdated(await this.users.removeOwnAvatar(req.auth.user.id));
  }
}

// Purpose: Map role, permission-assignment, and permission-list routes to one service call each.
// Boundary: Declares the permission each route needs. Does not apply the safety rules.
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudCreated, crudDeleted, crudUpdated, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { CreateRoleDto, ReplaceRolePermissionsDto, UpdateRoleDto } from "../dto/roles.dto";
import { PermissionRecordResponse, RoleDetailResponse, RoleListItemResponse } from "../dto/roles.responses";
import { RolesService } from "../services/roles.service";
import { PermissionRecord, RoleDetail, RoleView } from "../types";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });
const badId = { status: 400, description: "The id is not a UUID." };
const noRole = { status: 404, description: "No role has this id." };

@ApiTags("roles")
@ApiCookieAuth("tw_access")
@Controller("roles")
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions("roles.read")
  @ApiOperation({ summary: "List roles" })
  @ApiDataListResponse(200, RoleListItemResponse, "System roles first, then the others by slug.")
  @ApiErrorResponses([signedIn, needsPermission("roles.read")])
  list(): Promise<RoleView[]> {
    return this.roles.list();
  }

  @Get(":id")
  @RequirePermissions("roles.read")
  @ApiOperation({ summary: "Read one role with its permissions" })
  @ApiDataResponse(200, RoleDetailResponse, "The role and its permissions, ordered by slug.")
  @ApiErrorResponses([badId, signedIn, needsPermission("roles.read"), noRole])
  get(@Param("id", ParseUUIDPipe) id: string): Promise<RoleDetail> {
    return this.roles.get(id);
  }

  @Post()
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "Create a role with no permissions" })
  @ApiDataResponse(201, RoleDetailResponse, "The new role. Assign permissions with PUT /roles/{id}/permissions.")
  @ApiErrorResponses([{ status: 400, description: "A field failed validation." }, signedIn, needsPermission("roles.manage"), { status: 409, description: "The slug is already used." }])
  async create(@Body() body: CreateRoleDto): Promise<ControllerResult<RoleDetail>> {
    return crudCreated(await this.roles.create(body));
  }

  @Patch(":id")
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "Change the name or description of a role" })
  @ApiDataResponse(200, RoleDetailResponse, "The role after the change. The slug cannot change. An empty body changes nothing.")
  @ApiErrorResponses([{ status: 400, description: "The id is not a UUID, or a field failed validation." }, signedIn, needsPermission("roles.manage"), noRole])
  async update(@Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateRoleDto): Promise<ControllerResult<RoleDetail>> {
    return crudUpdated(await this.roles.update(id, body));
  }

  @Delete(":id")
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "Delete a role that no user holds" })
  @ApiEmptyDataResponse(200, "The role and its permission links are deleted.", Messages.common.deleted)
  @ApiErrorResponses([badId, signedIn, needsPermission("roles.manage"), noRole, { status: 409, description: "The role is a system role, or users still hold it." }])
  async remove(@Param("id", ParseUUIDPipe) id: string): Promise<ControllerResult<Record<string, never>>> {
    await this.roles.remove(id);
    return crudDeleted();
  }

  @Put(":id/permissions")
  @RequirePermissions("permissions.assign")
  @ApiOperation({ summary: "Replace the permissions of a role" })
  @ApiDataResponse(200, RoleDetailResponse, "The role with its new permission set. Users holding the role get the change on their next request.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, the body is invalid, or a slug is not a known permission." },
    signedIn,
    needsPermission("permissions.assign"),
    noRole,
    {
      status: 409,
      description:
        "The change would leave no active user with permissions.assign, it would remove roles.read, roles.manage, permissions.read, permissions.assign, salary.read, or salary.manage from the CEO role, or it would grant salary.read or salary.manage to another role.",
    },
  ])
  async replacePermissions(@Param("id", ParseUUIDPipe) id: string, @Body() body: ReplaceRolePermissionsDto): Promise<ControllerResult<RoleDetail>> {
    return crudUpdated(await this.roles.replacePermissions(id, body.permissions));
  }
}

@ApiTags("permissions")
@ApiCookieAuth("tw_access")
@Controller("permissions")
export class PermissionsController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions("permissions.read")
  @ApiOperation({ summary: "List every permission" })
  @ApiDataListResponse(200, PermissionRecordResponse, "Ordered by slug. Use the slugs in PUT /roles/{id}/permissions.")
  @ApiErrorResponses([signedIn, needsPermission("permissions.read")])
  list(): Promise<PermissionRecord[]> {
    return this.roles.listPermissions();
  }
}

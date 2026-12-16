// Purpose: Map department routes to one service call each.
// Boundary: Declares the permission each route needs. Does not apply the delete rule.
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudCreated, crudDeleted, crudUpdated, type ControllerResult } from "../../../common/api-response";
import { Messages } from "../../../common/messages";
import { ApiDataListResponse, ApiDataResponse, ApiEmptyDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { CreateDepartmentDto, UpdateDepartmentDto } from "../dto/departments.dto";
import { DepartmentResponse } from "../dto/departments.responses";
import { DepartmentsService } from "../services/departments.service";
import { DepartmentView } from "../types";

const signedIn = [{ status: 401, description: "The access cookie is missing or expired." }];
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });

@ApiTags("departments")
@ApiCookieAuth("tw_access")
@Controller("departments")
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @RequirePermissions("departments.read")
  @ApiOperation({ summary: "List departments" })
  @ApiDataListResponse(200, DepartmentResponse, "Every department, ordered by code.")
  @ApiErrorResponses([...signedIn, needsPermission("departments.read")])
  list(): Promise<DepartmentView[]> {
    return this.departments.list();
  }

  @Get(":id")
  @RequirePermissions("departments.read")
  @ApiOperation({ summary: "Read one department" })
  @ApiDataResponse(200, DepartmentResponse, "The department.")
  @ApiErrorResponses([{ status: 400, description: "The id is not a UUID." }, ...signedIn, needsPermission("departments.read"), { status: 404, description: "No department has this id." }])
  get(@Param("id", ParseUUIDPipe) id: string): Promise<DepartmentView> {
    return this.departments.get(id);
  }

  @Post()
  @RequirePermissions("departments.manage")
  @ApiOperation({ summary: "Create a department" })
  @ApiDataResponse(201, DepartmentResponse, "The new department.")
  @ApiErrorResponses([
    { status: 400, description: "A field failed validation." },
    ...signedIn,
    needsPermission("departments.manage"),
    { status: 409, description: "The code or the name is already used." },
  ])
  async create(@Body() body: CreateDepartmentDto): Promise<ControllerResult<DepartmentView>> {
    return crudCreated(await this.departments.create(body));
  }

  @Patch(":id")
  @RequirePermissions("departments.manage")
  @ApiOperation({ summary: "Change the code or name of a department" })
  @ApiDataResponse(200, DepartmentResponse, "The department after the change. An empty body changes nothing.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, or a field failed validation." },
    ...signedIn,
    needsPermission("departments.manage"),
    { status: 404, description: "No department has this id." },
    { status: 409, description: "The code or the name is already used." },
  ])
  async update(@Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateDepartmentDto): Promise<ControllerResult<DepartmentView>> {
    return crudUpdated(await this.departments.update(id, body));
  }

  @Delete(":id")
  @RequirePermissions("departments.manage")
  @ApiOperation({ summary: "Delete a department that has no employees" })
  @ApiEmptyDataResponse(200, "The department is deleted.", Messages.common.deleted)
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID." },
    ...signedIn,
    needsPermission("departments.manage"),
    { status: 404, description: "No department has this id." },
    { status: 409, description: "The department still has employees." },
  ])
  async remove(@Param("id", ParseUUIDPipe) id: string): Promise<ControllerResult<Record<string, never>>> {
    await this.departments.remove(id);
    return crudDeleted();
  }
}

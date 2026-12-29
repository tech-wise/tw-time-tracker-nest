// Purpose: Map salary routes to one service call each: an employee's rate and payslips, and the payroll periods.
// Boundary: Every route needs salary.read or salary.manage, which only the CEO role holds. Applies no salary rule and passes the signed-in user as the one who saved or finalized.
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { crudUpdated, recordAdded, type ControllerResult } from "../../../common/api-response";
import { ApiDataResponse, ApiErrorResponses } from "../../../common/swagger";
import { RequirePermissions } from "../../auth/guards/auth.decorators";
import { AuthenticatedRequest } from "../../auth/guards/request";
import { CreatePayrollPeriodDto, GenerateEmployeePayslipDto, SetSalaryRateDto } from "../dto/salary.dto";
import { PayrollPeriodDetailResponse, PayrollPeriodListResponse, PayrollRunResponse, PayslipListResponse, PayslipResponse, SalaryRateHistoryResponse, SalaryRateResponse } from "../dto/salary.responses";
import { PayrollService } from "../services/payroll.service";
import { SalaryRatesService } from "../services/salary-rates.service";
import { PayrollPeriodDetail, PayrollPeriodView, PayrollRun, PayslipView, SalaryRateHistory, SalaryRateView } from "../types";

const signedIn = { status: 401, description: "The access cookie is missing or expired." };
const needsPermission = (slug: string) => ({ status: 403, description: `The role lacks ${slug}, or a password change is required first.` });
const badId = { status: 400, description: "The id is not a UUID." };
const noEmployee = { status: 404, description: "No employee has this id." };
const noPeriod = { status: 404, description: "No payroll period has this id." };

@ApiTags("salary")
@ApiCookieAuth("tw_access")
@Controller("employees/:id")
export class EmployeeSalaryController {
  constructor(
    private readonly rates: SalaryRatesService,
    private readonly payroll: PayrollService,
  ) {}

  @Get("salary-rate")
  @RequirePermissions("salary.read")
  @ApiOperation({ summary: "Read an employee's salary rate and its history" })
  @ApiDataResponse(200, SalaryRateHistoryResponse, "The rate in effect today and every rate, newest first.")
  @ApiErrorResponses([
    badId,
    signedIn,
    needsPermission("salary.read"),
    noEmployee,
    { status: 409, description: "The employee is the CEO. CEO salary is managed outside payroll." },
  ])
  history(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<SalaryRateHistory> {
    return this.rates.history(id, req.auth.user.role.slug);
  }

  @Put("salary-rate")
  @RequirePermissions("salary.manage")
  @ApiOperation({ summary: "Set a new salary rate. The previous rate stays in the history" })
  @ApiDataResponse(200, SalaryRateResponse, "The new rate. The open rate now ends the day before it starts.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, a field failed validation, or effectiveFrom is not after the current rate's start date." },
    signedIn,
    needsPermission("salary.manage"),
    noEmployee,
    { status: 409, description: "The employee already has this amount and currency, the rate changed at the same moment, or the employee is the CEO." },
  ])
  async set(@Param("id", ParseUUIDPipe) id: string, @Body() body: SetSalaryRateDto, @Req() req: AuthenticatedRequest): Promise<ControllerResult<SalaryRateView>> {
    return crudUpdated(await this.rates.set(id, body, req.auth.user.id, req.auth.user.role.slug));
  }

  @Get("payslips")
  @RequirePermissions("salary.read")
  @ApiOperation({ summary: "Read an employee's payslips, newest month first" })
  @ApiDataResponse(200, PayslipListResponse, "One payslip per payroll period the employee is in.")
  @ApiErrorResponses([badId, signedIn, needsPermission("salary.read"), noEmployee])
  async payslips(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<{ items: PayslipView[] }> {
    return { items: await this.payroll.employeePayslips(id, req.auth.user.role.slug) };
  }

  @Post("payslips")
  @RequirePermissions("salary.manage")
  @ApiOperation({ summary: "Generate or refresh one employee's payslip for a month (including mid-month)" })
  @ApiDataResponse(201, PayslipResponse, "The payslip. Creates a DRAFT period for the month when none exists. Perfect-attendance bonus is only added after the month ends.")
  @ApiErrorResponses([
    { status: 400, description: "The id is not a UUID, a field failed validation, or the month is after the current month." },
    signedIn,
    needsPermission("salary.manage"),
    noEmployee,
    { status: 409, description: "The period is finalized, the employee has no rate, they were not employed in that month, their salary is handled outside the system, or the employee is the CEO." },
  ])
  async generatePayslip(@Param("id", ParseUUIDPipe) id: string, @Body() body: GenerateEmployeePayslipDto): Promise<ControllerResult<PayslipView>> {
    return recordAdded(await this.payroll.generateEmployeePayslip(id, body.year, body.month));
  }
}

@ApiTags("salary")
@ApiCookieAuth("tw_access")
@Controller("payroll-periods")
export class PayrollPeriodsController {
  constructor(private readonly payroll: PayrollService) {}

  @Get()
  @RequirePermissions("salary.read")
  @ApiOperation({ summary: "List the payroll periods, newest month first" })
  @ApiDataResponse(200, PayrollPeriodListResponse, "Each period with its status and payslip count.")
  @ApiErrorResponses([signedIn, needsPermission("salary.read")])
  async list(): Promise<{ items: PayrollPeriodView[] }> {
    return { items: await this.payroll.listPeriods() };
  }

  @Post()
  @RequirePermissions("salary.manage")
  @ApiOperation({ summary: "Create a payroll period for a month and calculate its payslips" })
  @ApiDataResponse(201, PayrollRunResponse, "The new DRAFT period, its payslips, and the employees skipped for lack of a salary rate.")
  @ApiErrorResponses([
    { status: 400, description: "A field failed validation, or the month is after the current month." },
    signedIn,
    needsPermission("salary.manage"),
    { status: 409, description: "A period for this month already exists." },
  ])
  async create(@Body() body: CreatePayrollPeriodDto): Promise<ControllerResult<PayrollRun>> {
    return recordAdded(await this.payroll.createPeriod(body.year, body.month));
  }

  @Get(":id")
  @RequirePermissions("salary.read")
  @ApiOperation({ summary: "Read a payroll period with its payslips" })
  @ApiDataResponse(200, PayrollPeriodDetailResponse, "The period, its payslips ordered by employee id, and the skipped employees.")
  @ApiErrorResponses([badId, signedIn, needsPermission("salary.read"), noPeriod])
  get(@Param("id", ParseUUIDPipe) id: string): Promise<PayrollPeriodDetail> {
    return this.payroll.getPeriod(id);
  }

  @Post(":id/recalculate")
  @HttpCode(200)
  @RequirePermissions("salary.manage")
  @ApiOperation({ summary: "Calculate a DRAFT period again from the current rates and attendance" })
  @ApiDataResponse(200, PayrollRunResponse, "The period with freshly calculated payslips and the skipped employees.")
  @ApiErrorResponses([badId, signedIn, needsPermission("salary.manage"), noPeriod, { status: 409, description: "The period is finalized, or it changed at the same moment." }])
  async recalculate(@Param("id", ParseUUIDPipe) id: string): Promise<ControllerResult<PayrollRun>> {
    return crudUpdated(await this.payroll.recalculate(id));
  }

  @Post(":id/finalize")
  @HttpCode(200)
  @RequirePermissions("salary.manage")
  @ApiOperation({ summary: "Finalize a DRAFT period after its month has ended" })
  @ApiDataResponse(200, PayrollPeriodDetailResponse, "The FINALIZED period, its payslips, and the skipped employees. They are never recalculated.")
  @ApiErrorResponses([badId, signedIn, needsPermission("salary.manage"), noPeriod, { status: 409, description: "The period is already finalized, its month has not ended, or it must be recalculated because a payslip predates the month end, no full calculation has run, or attendance, holidays, salary rates, or employment status changed since." }])
  async finalize(@Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<ControllerResult<PayrollPeriodDetail>> {
    return crudUpdated(await this.payroll.finalize(id, req.auth.user.id));
  }
}

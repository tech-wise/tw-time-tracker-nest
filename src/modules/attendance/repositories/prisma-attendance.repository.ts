// Purpose: Expose attendance persistence through AttendanceRepository.
// Boundary: Delegates records, the day board, dashboard cards, and insights to the matching Prisma query files. Does not decide who may mark or comment.
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import {
  AddAttendanceCommentCommand,
  AttendanceCommentView,
  AttendanceLogQuery,
  AttendanceRecordView,
  AttendanceSessionView,
  AttendanceStatus,
  DailyAttendanceEmployee,
  MarkAttendanceWrite,
  UpdateAttendanceCommentCommand,
} from "../types";
import {
  AttendanceLogListResult,
  AttendanceRepository,
  DashboardInsightAggregate,
  DashboardInsightEmployeeRow,
  DashboardPeriodAggregate,
  DevicePunchWrite,
  LeanAttendanceMark,
  UnmarkedEmployeeListResult,
} from "./attendance.repository";
import { PrismaAttendanceBoard } from "./prisma-attendance-board";
import { PrismaAttendanceDashboard } from "./prisma-attendance-dashboard";
import { PrismaAttendanceInsights } from "./prisma-attendance-insights";
import { PrismaAttendanceRecords } from "./prisma-attendance-records";

@Injectable()
export class PrismaAttendanceRepository extends AttendanceRepository {
  private readonly records: PrismaAttendanceRecords;
  private readonly board: PrismaAttendanceBoard;
  private readonly dashboard: PrismaAttendanceDashboard;
  private readonly insights: PrismaAttendanceInsights;

  constructor(prisma: PrismaService) {
    super();
    this.records = new PrismaAttendanceRecords(prisma);
    this.board = new PrismaAttendanceBoard(prisma);
    this.dashboard = new PrismaAttendanceDashboard(prisma);
    this.insights = new PrismaAttendanceInsights(prisma, this.dashboard);
  }

  upsert(command: MarkAttendanceWrite): Promise<AttendanceRecordView> {
    return this.records.upsert(command);
  }

  remove(employeeId: string, date: string): Promise<boolean> {
    return this.records.remove(employeeId, date);
  }

  listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRecordView[]> {
    return this.records.listForEmployee(employeeId, from, to);
  }

  listForEmployees(employeeIds: string[], from: string, to: string): Promise<AttendanceRecordView[]> {
    return this.records.listForEmployees(employeeIds, from, to);
  }

  listLeanStatusMarks(employeeIds: string[], from: string, to: string): Promise<LeanAttendanceMark[]> {
    return this.records.listLeanStatusMarks(employeeIds, from, to);
  }

  listOnDate(employeeIds: string[], date: string): Promise<AttendanceRecordView[]> {
    return this.records.listOnDate(employeeIds, date);
  }

  listDailyBoard(query: {
    date: string;
    page: number;
    pageSize: number;
    departmentId?: string;
    departmentIds?: string[];
    employeeIds?: string[];
    statuses?: readonly AttendanceStatus[];
    search?: string;
  }): Promise<{ items: Array<{ employee: DailyAttendanceEmployee; record: AttendanceRecordView | null }>; total: number }> {
    return this.board.listDailyBoard(query);
  }

  listUnmarkedEmployees(query: {
    from: string;
    to: string;
    expectedDays: readonly string[];
    page: number;
    pageSize: number;
    departmentIds?: string[];
    employeeIds?: string[];
    search?: string;
    sortBy?: string;
    sortDir?: string;
  }): Promise<UnmarkedEmployeeListResult> {
    return this.board.listUnmarkedEmployees(query);
  }

  listDashboardCardRows(query: {
    card: string;
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: string;
  }): Promise<{
    total: number;
    items: Array<{
      employee: DailyAttendanceEmployee;
      date: string | null;
      detail: string | null;
      status?: AttendanceStatus | null;
      arrivalMinutes?: number | null;
      departureMinutes?: number | null;
      overtimeMinutes?: number | null;
    }>;
  }> {
    return this.dashboard.listDashboardCardRows(query);
  }

  aggregateInsightSeries(query: {
    from: string;
    to: string;
    workingDays: readonly string[];
    timeZone: string;
  }): Promise<DashboardInsightAggregate> {
    return this.insights.aggregateInsightSeries(query);
  }

  listInsightEmployeeAverages(query: {
    from: string;
    to: string;
    metric: "arrival" | "departure" | "duration";
    timeZone: string;
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: string;
  }): Promise<{ total: number; items: DashboardInsightEmployeeRow[] }> {
    return this.insights.listInsightEmployeeAverages(query);
  }

  listLog(
    query: AttendanceLogQuery & {
      excludeEmploymentStatuses?: readonly string[];
      excludeEmployeeIds?: readonly string[];
    },
  ): Promise<AttendanceLogListResult> {
    return this.records.listLog(query);
  }

  listInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceLogListResult["items"]> {
    return this.records.listInRange(from, to, options);
  }

  listMarksInRange(
    from: string,
    to: string,
    options?: { excludeEmployeeIds?: readonly string[]; excludeEmploymentStatuses?: readonly string[] },
  ): Promise<AttendanceRecordView[]> {
    return this.records.listMarksInRange(from, to, options);
  }

  aggregateDashboardPeriod(query: {
    from: string;
    to: string;
    expectedDays: readonly string[];
    holidayDays: readonly string[];
    timeZone: string;
    lateAfterMinutes: number;
    lateDepartureAfterMinutes: number;
    overtimeThresholdMinutes: number;
  }): Promise<DashboardPeriodAggregate> {
    return this.dashboard.aggregateDashboardPeriod(query);
  }

  listExtraDayMarks(query: {
    from: string;
    to: string;
    holidayDays: readonly string[];
    limit?: number;
  }): Promise<AttendanceLogListResult["items"]> {
    return this.dashboard.listExtraDayMarks(query);
  }

  findOnDate(employeeId: string, date: string): Promise<AttendanceRecordView | null> {
    return this.records.findOnDate(employeeId, date);
  }

  writeDevicePunch(command: DevicePunchWrite): Promise<AttendanceRecordView> {
    return this.records.writeDevicePunch(command);
  }

  listSessions(employeeId: string, date: string): Promise<AttendanceSessionView[]> {
    return this.records.listSessions(employeeId, date);
  }

  findRecordId(employeeId: string, date: string): Promise<string | null> {
    return this.records.findRecordId(employeeId, date);
  }

  addComment(command: AddAttendanceCommentCommand & { attendanceRecordId: string }): Promise<AttendanceCommentView> {
    return this.records.addComment(command);
  }

  listComments(attendanceRecordId: string): Promise<AttendanceCommentView[]> {
    return this.records.listComments(attendanceRecordId);
  }

  findCommentById(commentId: string): Promise<AttendanceCommentView | null> {
    return this.records.findCommentById(commentId);
  }

  updateComment(command: UpdateAttendanceCommentCommand): Promise<AttendanceCommentView> {
    return this.records.updateComment(command);
  }

  removeComment(commentId: string): Promise<boolean> {
    return this.records.removeComment(commentId);
  }
}

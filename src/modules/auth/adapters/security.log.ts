// Purpose: Write one JSON security line and increment the auth counter.
// Boundary: An alert is error level. The line does not include the request body.
import { Injectable } from "@nestjs/common";
import { currentRequestId } from "../../../common/request-context";
import { MetricsService } from "../../../observability/metrics.service";
import { SecurityLog } from "./ports";
import { SecurityNotice } from "../types";

@Injectable()
export class JsonSecurityLog extends SecurityLog {
  constructor(private readonly metrics: MetricsService) {
    super();
  }

  write(notice: SecurityNotice): void {
    this.metrics.authEvents.inc({ event: notice.eventType, outcome: notice.outcome });
    const line = {
      level: notice.alert ? "error" : notice.outcome === "success" ? "info" : "warn",
      time: new Date().toISOString(),
      requestId: currentRequestId(),
      eventType: notice.eventType,
      outcome: notice.outcome,
      userId: notice.userId,
      alert: notice.alert === true,
      ...(notice.reason ? { reason: notice.reason } : {}),
    };
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
}

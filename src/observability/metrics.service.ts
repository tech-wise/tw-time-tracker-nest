// Purpose: Hold the counters and histograms scraped from /metrics.
// Boundary: Does not decide which auth events exist. Callers increment authEvents.
import { Injectable } from "@nestjs/common";
import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

@Injectable()
export class MetricsService {
  readonly registry = new Registry();
  readonly httpRequests: Counter<"method" | "status">;
  readonly httpDuration: Histogram<"method">;
  readonly authEvents: Counter<"event" | "outcome">;

  constructor() {
    collectDefaultMetrics({ register: this.registry });
    this.httpRequests = new Counter({
      name: "http_requests_total",
      help: "HTTP responses",
      labelNames: ["method", "status"],
      registers: [this.registry],
    });
    this.httpDuration = new Histogram({
      name: "http_request_duration_seconds",
      help: "HTTP request duration",
      labelNames: ["method"],
      registers: [this.registry],
    });
    this.authEvents = new Counter({
      name: "auth_events_total",
      help: "Authentication and authorization outcomes",
      labelNames: ["event", "outcome"],
      registers: [this.registry],
    });
  }
}

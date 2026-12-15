// Purpose: Record status and duration for each HTTP request.
// Boundary: Does not change the response. Failures are counted too.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable, tap } from "rxjs";
import { MetricsService } from "./metrics.service";

@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const started = process.hrtime.bigint();
    const req = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      tap({
        next: () => this.record(req, context, started),
        error: () => this.record(req, context, started),
      }),
    );
  }

  private record(req: Request, context: ExecutionContext, started: bigint): void {
    const res = context.switchToHttp().getResponse<Response>();
    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    this.metrics.httpDuration.observe({ method: req.method }, seconds);
    this.metrics.httpRequests.inc({ method: req.method, status: String(res.statusCode) });
  }
}

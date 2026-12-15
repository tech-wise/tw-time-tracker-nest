// Purpose: Expose the Prometheus scrape.
// Boundary: GET /metrics, plain text, outside /api/v1. Not wrapped in the JSON envelope.
import { Controller, Get, Header, Res } from "@nestjs/common";
import { ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Public } from "../modules/auth/guards/auth.decorators";
import { MetricsService } from "./metrics.service";

@ApiTags("ops")
@Controller()
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get("metrics")
  @Public()
  @ApiOperation({ summary: "Prometheus metrics. Plain text, outside /api/v1, and not wrapped in the JSON envelope." })
  @ApiProduces("text/plain")
  @Header("Content-Type", "text/plain; version=0.0.4")
  async scrape(@Res() res: Response): Promise<void> {
    res.send(await this.metrics.registry.metrics());
  }
}

// Purpose: Report whether the process and the database can serve traffic.
// Boundary: Live does not touch PostgreSQL. Ready runs SELECT 1 and nothing else.
import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { ApiOperation, ApiProperty, ApiTags } from "@nestjs/swagger";
import { ok, type ControllerResult } from "../common/api-response";
import { Messages } from "../common/messages";
import { ApiDataResponse, ApiErrorResponses } from "../common/swagger";
import { PrismaService } from "../database/prisma.service";
import { Public } from "../modules/auth/guards/auth.decorators";

class HealthResponse {
  @ApiProperty({ example: "ok" })
  status!: string;
}

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("live")
  @Public()
  @ApiOperation({ summary: "Process is up" })
  @ApiDataResponse(200, HealthResponse, "The process can accept requests. Does not check the database.")
  // Process only. A database outage still returns ok.
  live(): ControllerResult<{ status: "ok" }> {
    return ok(Messages.health.live, { status: "ok" });
  }

  @Get("ready")
  @Public()
  @ApiOperation({ summary: "Database is reachable" })
  @ApiDataResponse(200, HealthResponse, "PostgreSQL answered.")
  @ApiErrorResponses([{ status: 503, description: "The database did not answer." }])
  // Ready only when PostgreSQL accepts SELECT 1.
  async ready(): Promise<ControllerResult<{ status: "ok" }>> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return ok(Messages.health.ready, { status: "ok" });
    } catch {
      process.stdout.write(`${JSON.stringify({ level: "error", alert: true, message: "Readiness check failed" })}\n`);
      throw new ServiceUnavailableException(Messages.errors.databaseUnavailable);
    }
  }
}

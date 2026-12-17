// Purpose: Purge old auth noise and finished mail jobs so append-only tables stay bounded.
// Boundary: No HTTP. Call from ops scripts or a future scheduler. Defaults keep 90 days.
import { Injectable } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

export type RetentionReport = {
  loginAttempts: number;
  securityEvents: number;
  refreshTokens: number;
  jobRuns: number;
};

@Injectable()
export class RetentionService {
  constructor(private readonly prisma: PrismaService) {}

  // Deletes rows older than `keepDays`. Expired/revoked refresh tokens are removed regardless of age once past expiresAt.
  async purge(keepDays = 90): Promise<RetentionReport> {
    const cutoff = new Date(Date.now() - keepDays * 24 * 60 * 60 * 1000);
    const now = new Date();
    const [loginAttempts, securityEvents, refreshTokens, jobRuns] = await Promise.all([
      this.prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: cutoff } } }),
      this.prisma.securityEvent.deleteMany({ where: { occurredAt: { lt: cutoff } } }),
      this.prisma.refreshToken.deleteMany({
        where: {
          OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: cutoff } }],
        },
      }),
      this.prisma.jobRun.deleteMany({
        where: {
          status: { in: ["completed", "failed"] },
          finishedAt: { lt: cutoff },
        },
      }),
    ]);
    return {
      loginAttempts: loginAttempts.count,
      securityEvents: securityEvents.count,
      refreshTokens: refreshTokens.count,
      jobRuns: jobRuns.count,
    };
  }
}

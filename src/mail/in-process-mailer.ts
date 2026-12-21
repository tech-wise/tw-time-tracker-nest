// Purpose: Queue and retry mail inside this process.
// Boundary: No Redis and no second worker. A restart drops a send that has not finished.
// Concurrency is capped so a burst of OTP/welcome emails cannot open unbounded SMTP work.
import { randomUUID } from "node:crypto";
import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Mailer } from "../modules/auth/adapters/ports";
import { EmailMessage } from "../modules/auth/types";
import { PrismaService } from "../database/prisma.service";
import { SmtpMailSender } from "./smtp-mail.sender";

const MAX_ATTEMPTS = 5;
const FIRST_DELAY_MS = 5_000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function maxInflight(): number {
  const parsed = Number(process.env.MAIL_MAX_INFLIGHT ?? 8);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 8;
}

// A 4xx from the mail server will not succeed on a later attempt.
function permanentMailError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("responseCode" in error)) {
    return false;
  }
  const code = Number(error.responseCode);
  return code >= 400 && code < 500;
}

@Injectable()
export class InProcessMailer extends Mailer implements OnModuleDestroy {
  private readonly inflight = new Set<Promise<void>>();
  private readonly waiting: Array<() => void> = [];
  private active = 0;
  private stopped = false;

  constructor(
    private readonly smtp: SmtpMailSender,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async send(message: EmailMessage): Promise<void> {
    // The row is recorded first. Delivery continues after this returns, so the HTTP response does not wait on SMTP.
    const externalId = randomUUID();
    await this.prisma.jobRun.create({
      data: {
        queue: "mail",
        jobName: "send-email",
        externalId,
        status: "queued",
        attempt: 0,
        maxAttempts: MAX_ATTEMPTS,
      },
    });
    if (process.env.VERCEL === "1") {
      await this.markActive(externalId, 1);
      try {
        await this.smtp.deliver(message);
      } catch (error) {
        const code = error instanceof Error && "code" in error ? String(error.code) : "UNKNOWN";
        await this.prisma.jobRun.update({
          where: { externalId },
          data: { status: "failed", finishedAt: new Date(), lastError: `SMTP delivery failed (${code})` },
        });
        throw new Error("SMTP delivery failed");
      }
      await this.markCompleted(externalId);
      return;
    }
    const task = this.runQueued(externalId, message);
    this.inflight.add(task);
    void task.finally(() => {
      this.inflight.delete(task);
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    for (const resume of this.waiting.splice(0)) {
      resume();
    }
    await Promise.allSettled([...this.inflight]);
  }

  private async runQueued(externalId: string, message: EmailMessage): Promise<void> {
    await this.acquireSlot();
    try {
      if (!this.stopped) {
        await this.deliver(externalId, message, 1);
      }
    } finally {
      this.releaseSlot();
    }
  }

  private async acquireSlot(): Promise<void> {
    if (this.active < maxInflight()) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiting.push(resolve);
    });
    this.active += 1;
  }

  private releaseSlot(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiting.shift();
    if (next) {
      next();
    }
  }

  private async deliver(externalId: string, message: EmailMessage, attempt: number): Promise<void> {
    await this.markActive(externalId, attempt);
    try {
      await this.smtp.deliver(message);
      await this.markCompleted(externalId);
    } catch (error) {
      await this.retryOrFail(externalId, message, attempt, error);
    }
  }

  private async markActive(externalId: string, attempt: number): Promise<void> {
    await this.prisma.jobRun.update({
      where: { externalId },
      data: { status: "active", attempt, startedAt: new Date() },
    });
  }

  private async markCompleted(externalId: string): Promise<void> {
    await this.prisma.jobRun.update({
      where: { externalId },
      data: { status: "completed", finishedAt: new Date(), lastError: null, nextRetryAt: null },
    });
  }

  private async retryOrFail(externalId: string, message: EmailMessage, attempt: number, error: unknown): Promise<void> {
    const lastError = error instanceof Error ? error.message.slice(0, 500) : "Mail send failed";
    const giveUp = permanentMailError(error) || attempt >= MAX_ATTEMPTS || this.stopped;
    const delayMs = FIRST_DELAY_MS * 2 ** (attempt - 1);
    await this.prisma.jobRun.update({
      where: { externalId },
      data: {
        status: giveUp ? "failed" : "retrying",
        attempt,
        lastError,
        nextRetryAt: giveUp ? null : new Date(Date.now() + delayMs),
        finishedAt: giveUp ? new Date() : null,
      },
    });
    if (giveUp) {
      return;
    }
    await wait(delayMs);
    if (!this.stopped) {
      await this.deliver(externalId, message, attempt + 1);
    }
  }
}

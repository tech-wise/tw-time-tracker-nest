// Purpose: Deliver one message over SMTP.
// Boundary: Sends the HTML part and the plain-text part together. No retries and no job row.
import { Injectable } from "@nestjs/common";
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { EmailMessage } from "../modules/auth/domain/ports";

@Injectable()
export class SmtpMailSender {
  private readonly transport: Transporter;

  constructor(
    private readonly from: string,
    host: string,
    port: number,
  ) {
    this.transport = nodemailer.createTransport({ host, port, secure: false });
  }

  // One SMTP send. Callers handle retry.
  async deliver(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}

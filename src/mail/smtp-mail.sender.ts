// Purpose: Deliver one message over SMTP.
// Boundary: Sends the HTML part and the plain-text part together. No retries and no job row.
import { Injectable } from "@nestjs/common";
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { EmailMessage } from "../modules/auth/types";

@Injectable()
export class SmtpMailSender {
  private readonly transport: Transporter;

  constructor(
    private readonly from: string,
    host: string,
    port: number,
    user?: string,
    pass?: string,
  ) {
    if (Boolean(user) !== Boolean(pass)) {
      throw new Error("SMTP_USER and SMTP_APP_PASSWORD must be configured together");
    }
    this.transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      ...(user && pass ? { auth: { user, pass }, requireTLS: true } : {}),
    });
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

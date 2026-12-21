// Purpose: Build the login-code, password-reset, and new-account welcome messages. The login email links to /verify; the reset email links to /reset-password; the welcome email carries a temporary password.
// Boundary: HTML and plain text carry the same secrets and expiry. Codes and passwords are never placed in a URL. The mark comes from src/mail/assets/tw-logo.svg.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EmailMessage } from "../modules/auth/types";

type EmailContent = Pick<EmailMessage, "subject" | "text" | "html">;

type ActionEmail = {
  subject: string;
  preheader: string;
  heading: string;
  intro: string;
  codeLabel: string;
  code: string;
  expiresIn: string;
  actionLabel?: string;
  actionUrl?: string;
  ignore: string;
};

export class PublicLinks {
  constructor(private readonly origin: string) {}

  loginPage(): string {
    return `${this.origin}/login`;
  }

  verifyPage(): string {
    return `${this.origin}/verify`;
  }

  resetPasswordPage(): string {
    return `${this.origin}/reset-password`;
  }
}

export function loginCodeEmail(input: { code: string; minutes: number; verifyUrl: string }): EmailContent {
  const minutes = input.minutes;
  return renderEmail({
    subject: "Your TW Time Tracker login code",
    preheader: `Your login code expires in ${minutes} minutes.`,
    heading: "Your login code",
    intro: "Use this code to finish logging in to TW Time Tracker.",
    codeLabel: "Login code",
    code: input.code,
    expiresIn: `This code expires in ${minutes} minutes.`,
    actionLabel: "Enter your code",
    actionUrl: input.verifyUrl,
    ignore: "If you did not try to log in, you can ignore this email.",
  });
}

export function passwordResetEmail(input: { code: string; minutes: number; resetUrl: string }): EmailContent {
  const minutes = input.minutes;
  return renderEmail({
    subject: "Reset your TW Time Tracker password",
    preheader: `Your password reset code expires in ${minutes} minutes.`,
    heading: "Reset your password",
    intro: "Enter this code on the password reset page. The code is not included in the link.",
    codeLabel: "Reset code",
    code: input.code,
    expiresIn: `This code expires in ${minutes} minutes.`,
    actionLabel: "Reset your password",
    actionUrl: input.resetUrl,
    ignore: "If you did not ask for a reset, you can ignore this email.",
  });
}

export function accountWelcomeEmail(input: { firstName: string; temporaryPassword: string; loginUrl: string }): EmailContent {
  return renderEmail({
    subject: "Your TW Time Tracker account",
    preheader: "Your login is ready. Change your password on first sign-in.",
    heading: `Welcome, ${input.firstName}`,
    intro: "An account was created for you on TW Time Tracker. Sign in with this email and the temporary password below. You must set a new password before you can use the rest of the app.",
    codeLabel: "Temporary password",
    code: input.temporaryPassword,
    expiresIn: "Change this password on your first login.",
    actionLabel: "Sign in",
    actionUrl: input.loginUrl,
    ignore: "If you were not expecting this account, contact your administrator.",
  });
}

function renderEmail(message: ActionEmail): EmailContent {
  const action =
    message.actionLabel && message.actionUrl
      ? ["", `${message.actionLabel}:`, message.actionUrl]
      : [];
  const text = [
    message.heading,
    "",
    message.intro,
    "",
    `${message.codeLabel}: ${message.code}`,
    message.expiresIn,
    ...action,
    "",
    message.ignore,
    "",
    "Regards,",
    "TW Time Tracker",
  ].join("\n");

  return { subject: message.subject, text, html: htmlDocument(message) };
}

function htmlDocument(message: ActionEmail): string {
  const subject = escapeHtml(message.subject);
  const preheader = escapeHtml(message.preheader);
  const heading = escapeHtml(message.heading);
  const intro = escapeHtml(message.intro);
  const codeLabel = escapeHtml(message.codeLabel);
  const code = escapeHtml(message.code);
  const expiresIn = escapeHtml(message.expiresIn);
  const ignore = escapeHtml(message.ignore);
  const actionBlock =
    message.actionLabel && message.actionUrl
      ? `<a href="${escapeHtml(message.actionUrl)}" style="display:inline-block;padding:9px 16px;background:#1460ac;border-radius:6px;font-size:14px;line-height:1.2;font-weight:600;color:#ffffff;text-decoration:underline;">${escapeHtml(message.actionLabel)}</a>
              <p style="margin:10px 0 0;font-size:13px;line-height:1.4;color:#414142;">If the button does not open, copy this address:</p>
              <p style="margin:2px 0 0;font-size:13px;line-height:1.4;word-break:break-all;"><a href="${escapeHtml(message.actionUrl)}" style="color:#1460ac;text-decoration:underline;">${escapeHtml(message.actionUrl)}</a></p>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:#eef1f4;color:#414142;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:16px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e3e6ea;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="height:3px;background:#32c4eb;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="background:#1460ac;padding:12px 20px;">
              ${logoSvg()}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 20px 16px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;">
              <h1 style="margin:0 0 4px;font-size:20px;line-height:1.3;font-weight:600;color:#1a1c1e;">${heading}</h1>
              <p style="margin:0 0 14px;font-size:14px;line-height:1.45;color:#414142;">${intro}</p>
              <p style="margin:0 0 4px;font-size:12px;line-height:1.3;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#414142;">${codeLabel}</p>
              <p style="margin:0;padding:8px 12px;background:#f5f7f9;border-left:3px solid #1e94d2;border-radius:4px;font-size:26px;line-height:1.2;letter-spacing:0.16em;color:#1a1c1e;">${code}</p>
              <p style="margin:6px 0 14px;font-size:13px;line-height:1.4;color:#414142;">${expiresIn}</p>
              ${actionBlock}
              <p style="margin:14px 0 0;font-size:13px;line-height:1.4;color:#414142;">${ignore}</p>
              <p style="margin:14px 0 0;font-size:14px;line-height:1.4;color:#1a1c1e;">Regards,<br>TW Time Tracker</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function logoSvg(): string {
  const logo = readLogo();
  if (logo === null) {
    return "<strong>TW Time Tracker</strong>";
  }
  const raw = logo.replace(
    '<svg width="1724" height="718" viewBox="0 0 1724 718" fill="none" xmlns="http://www.w3.org/2000/svg">',
    '<svg role="img" aria-label="TW Time Tracker" width="176" height="73" viewBox="0 0 1724 718" xmlns="http://www.w3.org/2000/svg" style="display:block;width:176px;height:auto;">',
  );
  return raw.replace("<g ", "<title>TW Time Tracker</title><g ");
}

function readLogo(): string | null {
  const path = [join(__dirname, "assets", "tw-logo.svg"), join(process.cwd(), "src", "mail", "assets", "tw-logo.svg")].find((candidate) => existsSync(candidate));
  return path ? readFileSync(path, "utf8") : null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const escaped: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return escaped[character] ?? character;
  });
}

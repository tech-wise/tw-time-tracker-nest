// Purpose: Declare the message and notice shapes that cross the mail and security-log ports.
// Boundary: Data only. The port classes live in adapters/ports.ts.
export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type SecurityNotice = {
  eventType: string;
  outcome: "success" | "failure";
  userId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  alert?: boolean;
  // Short machine reason for a failure, such as "missing_cookie". Never a token or a code.
  reason?: string;
};

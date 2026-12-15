// Purpose: Declare the ports auth services depend on.
// Boundary: No implementations. Adapters live under infrastructure and mail.
export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export abstract class PasswordHasher {
  abstract hash(plain: string): Promise<string>;
  abstract verify(passwordHash: string, plain: string): Promise<boolean>;
  abstract equalize(plain: string): Promise<void>;
}

export abstract class AuthCrypto {
  abstract randomToken(): string;
  abstract sha256(value: string): string;
  abstract otpCode(): string;
  abstract hmacOtp(code: string): string;
  abstract sameHash(left: string, right: string): boolean;
  abstract accessToken(userId: string, sessionId: string): string;
  abstract readAccessToken(token: string): { userId: string; sessionId: string } | null;
}

export abstract class Clock {
  abstract now(): Date;
}

export type SecurityNotice = {
  eventType: string;
  outcome: "success" | "failure";
  userId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  alert?: boolean;
};

export abstract class SecurityLog {
  abstract write(notice: SecurityNotice): void;
}

export abstract class Mailer {
  abstract send(message: EmailMessage): Promise<void>;
}

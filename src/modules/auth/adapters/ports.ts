// Purpose: Declare the ports auth services depend on.
// Boundary: No implementations. Adapters sit beside this file or in src/mail. Data shapes live in types/.
import { AccessTokenPayload, EmailMessage, SecurityNotice } from "../types";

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
  abstract readAccessToken(token: string): AccessTokenPayload | null;
}

export abstract class OtpBypass {
  // True when the typed login code is the development bypass code. Always false in production.
  abstract accepts(code: string): boolean;
}

export abstract class Clock {
  abstract now(): Date;
}

export abstract class SecurityLog {
  abstract write(notice: SecurityNotice): void;
}

export abstract class Mailer {
  abstract send(message: EmailMessage): Promise<void>;
}

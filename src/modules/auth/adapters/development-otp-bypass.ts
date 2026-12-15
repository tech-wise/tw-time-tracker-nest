// Purpose: Accept one fixed login code in the development environment so sign-in works without reading email.
// Boundary: Holds the code, or null when the bypass is off. It decides nothing else: the password, the open code, and its expiry are still required. The environment decision is made in auth.config.ts.
import { OtpBypass } from "./ports";

export class DevelopmentOtpBypass extends OtpBypass {
  constructor(private readonly code: string | null) {
    super();
  }

  accepts(code: string): boolean {
    return this.code !== null && code === this.code;
  }
}

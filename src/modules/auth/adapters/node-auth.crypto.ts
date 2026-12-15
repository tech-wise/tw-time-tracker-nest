// Purpose: Create tokens and the HMAC of a one-time code.
// Boundary: The access token payload is the user id and the refresh family id. The one-time code is never stored.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { AuthCrypto } from "./ports";
import { AccessTokenPayload } from "../types";

@Injectable()
export class NodeAuthCrypto extends AuthCrypto {
  constructor(
    private readonly jwt: JwtService,
    private readonly otpSecret: string,
  ) {
    super();
  }

  randomToken(): string {
    return randomBytes(32).toString("base64url");
  }

  sha256(value: string): string {
    return createHash("sha256").update(value).digest("hex");
  }

  // Six characters from letters and digits. 0, O, 1, I, and L are left out because they look alike.
  otpCode(): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 6 }, () => alphabet[randomInt(0, alphabet.length)]).join("");
  }

  // HMAC of the code. The code itself is not kept. Case does not matter.
  hmacOtp(code: string): string {
    return createHmac("sha256", this.otpSecret).update(code.trim().toUpperCase()).digest("hex");
  }

  sameHash(left: string, right: string): boolean {
    const leftBytes = Buffer.from(left);
    const rightBytes = Buffer.from(right);
    if (leftBytes.length !== rightBytes.length) {
      return false;
    }
    return timingSafeEqual(leftBytes, rightBytes);
  }

  // Payload is { sub: userId, sid: refresh family id }. The family id lets each request check that the session is still live.
  accessToken(userId: string, sessionId: string): string {
    return this.jwt.sign({ sub: userId, sid: sessionId });
  }

  // A token without sid was issued before session binding and reads as invalid.
  readAccessToken(token: string): AccessTokenPayload | null {
    try {
      const payload = this.jwt.verify<{ sub?: unknown; sid?: unknown }>(token);
      if (typeof payload.sub !== "string" || typeof payload.sid !== "string" || payload.sid.length === 0) {
        return null;
      }
      return { userId: payload.sub, sessionId: payload.sid };
    } catch {
      return null;
    }
  }
}

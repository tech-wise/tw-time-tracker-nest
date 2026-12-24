// Purpose: Shared AuthGuard fakes for guard specs.
// Boundary: Stands in for crypto, the repository, the clock, and the HTTP request. No PostgreSQL.
import type { ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { AuthCrypto, Clock } from "../adapters/ports";
import { AuthRepository } from "../repositories/auth.repository";

export const now = new Date("2026-12-15T00:00:00.000Z");

export type Profile = { mustChangePassword: boolean; user: { id: string } };

export function repository(options: { live: boolean; active?: boolean }): AuthRepository {
  const fake = {
    findLiveProfile: (userId: string, familyId: string): Promise<Profile | null> => {
      if (!options.live || options.active === false) {
        return Promise.resolve(null);
      }
      return Promise.resolve({ mustChangePassword: false, user: { id: userId, familyId } });
    },
  };
  return fake as unknown as AuthRepository;
}

export function crypto(): AuthCrypto {
  const fake = {
    readAccessToken: (token: string) => {
      const [userId, sessionId] = token.split("|");
      return userId && sessionId ? { userId, sessionId } : null;
    },
  };
  return fake as unknown as AuthCrypto;
}

export const clock = { now: () => now } as Clock;

export function context(headers: { cookie?: string; authorization?: string }): { ctx: ExecutionContext; request: Request & { auth?: unknown } } {
  const request = {
    originalUrl: "/api/v1/session",
    cookies: headers.cookie ? { tw_access: headers.cookie } : {},
    header: (name: string) => (name === "authorization" ? headers.authorization : undefined),
  } as unknown as Request & { auth?: unknown };
  const handler = () => undefined;
  class Controller {}
  const ctx = {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { ctx, request };
}

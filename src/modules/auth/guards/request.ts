// Purpose: Read the cookies, the bearer header, and the client details from an incoming request.
// Boundary: Reads only. Setting and clearing cookies lives in controllers/http.ts.
import type { Request } from "express";
import { currentRequestId } from "../../../common/request-context";
import { RequestMeta, SessionView } from "../types";

// A request that the auth guard has accepted, with the loaded session on `auth`.
export type AuthenticatedRequest = Request & { auth: SessionView };

// Client address, truncated user agent, and the request id.
export function requestMeta(req: Request): RequestMeta {
  const agent = req.header("user-agent");
  return {
    ipAddress: req.ip ?? null,
    userAgent: agent ? agent.slice(0, 512) : null,
    requestId: currentRequestId(),
  };
}

// An empty or non-string cookie reads as missing.
export function readCookie(req: Request, name: string): string | undefined {
  const value = req.cookies?.[name];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

// The cookie wins. The Authorization: Bearer header is the fallback and goes through the same session check.
export function accessTokenFrom(request: Request): string | undefined {
  const bearer = request.header("authorization");
  return readCookie(request, "tw_access") ?? (bearer?.startsWith("Bearer ") ? bearer.slice(7) : undefined);
}

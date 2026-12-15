// Purpose: Build a security log notice from the request.
// Boundary: Password, code, token, and cookie values are not fields on the notice.
import { RequestMeta, SecurityNotice } from "../types";

export function securityEvent(
  eventType: string,
  outcome: "success" | "failure",
  userId: string | null,
  meta: RequestMeta,
  alert = false,
  reason?: string,
): SecurityNotice {
  return {
    eventType,
    outcome,
    userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    alert,
    ...(reason ? { reason } : {}),
  };
}

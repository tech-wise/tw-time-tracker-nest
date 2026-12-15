// Purpose: Keep one request id available anywhere in the request.
// Boundary: A caller-supplied id is kept only when it is 8–64 word characters. Otherwise a new UUID is used.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

type RequestStore = { requestId: string };

export const requestContext = new AsyncLocalStorage<RequestStore>();

export function currentRequestId(): string {
  return requestContext.getStore()?.requestId ?? "system";
}

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header("x-request-id");
    const requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader("x-request-id", requestId);
    requestContext.run({ requestId }, () => next());
  }
}

// Purpose: Wrap a successful JSON body as { success, requestId, message, data }.
// Boundary: 204 responses, bodies already sent, /metrics, and /iclock plain-text replies are left unchanged. Controllers that return ControllerResult keep their own message; otherwise create/update/delete use the common catalog strings.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable, map } from "rxjs";
import { isControllerResult, successBody } from "./api-response";
import { Messages } from "./messages";
import { currentRequestId } from "./request-context";

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data: unknown) => {
        const response = context.switchToHttp().getResponse<Response>();
        const request = context.switchToHttp().getRequest<Request>();
        if (response.headersSent || response.statusCode === 204 || data === undefined || request.path.startsWith("/iclock")) {
          return data;
        }
        if (isControllerResult(data)) {
          return successBody(data.data, currentRequestId(), data.message);
        }
        const method = context.switchToHttp().getRequest<Request>().method.toUpperCase();
        return successBody(data, currentRequestId(), messageForMethod(method));
      }),
    );
  }
}

function messageForMethod(method: string): string {
  switch (method) {
    case "POST":
      return Messages.common.created;
    case "PUT":
    case "PATCH":
      return Messages.common.updated;
    case "DELETE":
      return Messages.common.deleted;
    default:
      return Messages.common.completed;
  }
}

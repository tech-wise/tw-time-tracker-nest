// Purpose: Wrap a successful JSON body as { success, requestId, message, data }.
// Boundary: 204 responses and bodies already sent, including /metrics, are left unchanged.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Response } from "express";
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
        if (response.headersSent || response.statusCode === 204 || data === undefined) {
          return data;
        }
        if (isControllerResult(data)) {
          return successBody(data.data, currentRequestId(), data.message);
        }
        return successBody(data, currentRequestId(), Messages.common.completed);
      }),
    );
  }
}

// Purpose: Wrap a successful JSON body as { success, requestId, data }.
// Boundary: 204 responses and bodies already sent, including /metrics, are left unchanged.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Response } from "express";
import { Observable, map } from "rxjs";
import { successBody } from "./api-response";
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
        return successBody(data, currentRequestId());
      }),
    );
  }
}

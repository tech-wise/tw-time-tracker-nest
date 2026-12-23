// Purpose: Catch every exception and write the failure envelope.
// Boundary: The client never receives a stack, a query, or a secret. /iclock errors are plain text ERROR. Only unexpected errors are logged, and only by name.
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from "@nestjs/common";
import type { Request, Response } from "express";
import { mapException } from "./api-response";
import { currentRequestId } from "./request-context";

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const requestId = currentRequestId();
    const mapped = mapException(exception, requestId);
    if (mapped.status >= 500 && !(exception instanceof HttpException)) {
      const name = exception instanceof Error ? exception.name : "Error";
      process.stdout.write(
        `${JSON.stringify({ level: "error", time: new Date().toISOString(), requestId, message: "Unhandled error", error: name })}\n`,
      );
    }
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    // The attendance machine retries any reply that is not plain text.
    if (request.path.startsWith("/iclock")) {
      response.status(mapped.status).type("text/plain").send("ERROR");
      return;
    }
    response.status(mapped.status).json(mapped.body);
  }
}

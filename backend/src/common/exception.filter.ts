import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import type { Response } from "express";
import { AppError } from "./app-error";

const GENERIC: Partial<Record<number, { code: string; message: string }>> = {
  [HttpStatus.NOT_FOUND]: { code: "NOT_FOUND", message: "This endpoint doesn't exist." },
  [HttpStatus.PAYLOAD_TOO_LARGE]: { code: "FILE_TOO_LARGE", message: "The file is larger than the upload limit." },
  [HttpStatus.UNAUTHORIZED]: { code: "UNAUTHORIZED", message: "Log in to continue." },
};

/** Every error leaves the API as `{ error: { code, message, details? } }`; internals never do. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger("Errors");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const send = (status: number, code: string, message: string, details?: unknown) =>
      res.status(status).json({ error: details ? { code, message, details } : { code, message } });

    if (exception instanceof AppError) return send(exception.status, exception.code, exception.message, exception.details);
    if (exception instanceof ThrottlerException) {
      return send(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED", "Too many requests. Wait a minute and try again.");
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const known = GENERIC[status];
      if (known) return send(status, known.code, known.message);
      if (status < 500) return send(status, "VALIDATION_ERROR", "The request is invalid.");
    }

    this.log.error(exception instanceof Error ? exception.stack : String(exception));
    return send(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Something went wrong on our side. Try again in a moment.");
  }
}

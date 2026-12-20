import { HttpStatus, type PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";
import { AppError } from "./app-error";

/** Validates and parses a request part with a Zod schema; the handler receives the parsed value. */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const issues = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    throw new AppError(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", issues[0]?.message ?? "The request is invalid.", { issues });
  }
}

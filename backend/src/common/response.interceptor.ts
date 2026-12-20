import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from "@nestjs/common";
import { map } from "rxjs";

/** Return this from a handler to send `{ data: items, meta }` instead of `{ data }`. */
export class PageResult<T, M> {
  constructor(readonly items: T[], readonly meta: M) {}
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(
      map((body: unknown) => {
        if (body === undefined) return undefined; // 204 responses
        if (body instanceof PageResult) return { data: body.items, meta: body.meta };
        return { data: body };
      }),
    );
  }
}

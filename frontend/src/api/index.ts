import { config } from "@/lib/config";
import { httpClient } from "./http";
import { mockClient } from "./mock";
import type { ApiClient } from "./types";

export const api: ApiClient = config.apiMode === "http" ? httpClient : mockClient;
export { ApiError, errorMessage } from "./errors";
export type * from "./types";

import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().startsWith("postgresql://", "must be a postgresql:// connection string"),
  JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
  ML_SERVICE_URL: z.url().default("http://localhost:8000"),
  ML_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(20),
  // Playlists: how many tracks one can hold, and how many seconds from the middle of each track are analysed
  // (the model was trained on 30-second clips).
  PLAYLIST_MAX_TRACKS: z.coerce.number().int().positive().default(50),
  PLAYLIST_EXCERPT_SEC: z.coerce.number().min(6).max(600).default(30),
  // Below this confidence a track is filed under "not sure". Chosen from ml-service/reports/confidence_threshold.json.
  UNSURE_BELOW: z.coerce.number().min(0).max(1).default(0.55),
  // Background worker. Waiting audio is kept in UPLOAD_DIR until its track is classified.
  WORKER_ENABLED: bool.default(true),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  UPLOAD_DIR: z.string().min(1).default("storage/pending"),
  // Only needed when the frontend is served from a different origin than the API.
  CORS_ORIGIN: z.string().optional(),
  // How many reverse proxies sit in front of the API (0 = none). Needed so rate limits see the real client
  // address instead of the proxy's. Never set it higher than the real number of proxies: clients could then
  // forge their address with X-Forwarded-For.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // Secure cookies need HTTPS. Defaults to true in production, false otherwise.
  COOKIE_SECURE: bool.optional(),
});

export type AppConfig = Omit<z.infer<typeof schema>, "COOKIE_SECURE"> & {
  COOKIE_SECURE: boolean;
  maxUploadBytes: number;
};

export const APP_CONFIG = Symbol("APP_CONFIG");

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}\nSee backend/.env.example.`);
  }
  const c = parsed.data;
  return {
    ...c,
    COOKIE_SECURE: c.COOKIE_SECURE ?? c.NODE_ENV === "production",
    maxUploadBytes: Math.round(c.MAX_UPLOAD_MB * 1024 * 1024),
  };
}

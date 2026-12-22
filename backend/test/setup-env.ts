// Jest setup: load backend/.env, then point every test at the separate test database.
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const envFile = join(__dirname, "..", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

if (process.env.DATABASE_URL_TEST) process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
process.env.NODE_ENV = "test";
// Playlist tests drive the worker themselves, and never touch the development upload folder.
process.env.WORKER_ENABLED = "false";
process.env.UPLOAD_DIR = join(tmpdir(), "tunetag-test-uploads");

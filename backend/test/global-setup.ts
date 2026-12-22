// Runs once before all tests: makes sure we are pointed at the TEST database, then migrates it.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function globalSetup() {
  const envFile = join(__dirname, "..", ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) throw new Error("DATABASE_URL_TEST is not set. Tests refuse to run against the development database.");
  if (testUrl === process.env.DATABASE_URL) throw new Error("DATABASE_URL_TEST must differ from DATABASE_URL: tests wipe their database.");
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: testUrl } });
}

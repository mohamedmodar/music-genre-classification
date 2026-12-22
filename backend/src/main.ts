import { existsSync } from "node:fs";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { configureApp } from "./app.setup";
import { APP_CONFIG, type AppConfig } from "./config/config";

async function bootstrap() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  const { PORT, NODE_ENV } = app.get<AppConfig>(APP_CONFIG);
  await app.listen(PORT);
  Logger.log(`TuneTag API on http://localhost:${PORT}/api/v1${NODE_ENV !== "production" ? ` (docs: /api/docs)` : ""}`, "Bootstrap");
}

void bootstrap();

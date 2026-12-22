import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { APP_CONFIG, type AppConfig } from "./config/config";
import { AllExceptionsFilter } from "./common/exception.filter";
import { ResponseInterceptor } from "./common/response.interceptor";

/** Shared by main.ts and the e2e tests so both run the same pipeline. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get<AppConfig>(APP_CONFIG);
  app.setGlobalPrefix("api/v1");
  app.disable("x-powered-by");
  if (config.TRUST_PROXY > 0) app.set("trust proxy", config.TRUST_PROXY);
  app.use(helmet());
  app.use(cookieParser());
  if (config.CORS_ORIGIN) app.enableCors({ origin: config.CORS_ORIGIN.split(","), credentials: true });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new ResponseInterceptor());

  if (config.NODE_ENV !== "production") {
    const doc = new DocumentBuilder()
      .setTitle("TuneTag API")
      .setDescription("Responses are { data, meta? } on success and { error: { code, message } } on failure.")
      .setVersion("1.0")
      .addBearerAuth()
      .addCookieAuth("tt_refresh")
      .build();
    SwaggerModule.setup("api/docs", app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: "api/docs.json" });
  }
  return app;
}

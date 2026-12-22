import { Module } from "@nestjs/common";
import { MulterModule } from "@nestjs/platform-express";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { AuthModule } from "../auth/auth.module";
import { AnalysesController } from "./analyses.controller";
import { AnalysesService } from "./analyses.service";

@Module({
  imports: [
    AuthModule,
    // No storage/dest set, so multer keeps uploads in memory (never on disk). Size is capped while streaming.
    MulterModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => ({ limits: { fileSize: c.maxUploadBytes, files: 1, fields: 0 } }),
    }),
  ],
  controllers: [AnalysesController],
  providers: [AnalysesService],
})
export class AnalysesModule {}

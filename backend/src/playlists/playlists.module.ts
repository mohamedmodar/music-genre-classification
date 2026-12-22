import { Module } from "@nestjs/common";
import { MulterModule } from "@nestjs/platform-express";
import { AuthModule } from "../auth/auth.module";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { PlaylistWorker } from "./playlist.worker";
import { PlaylistsController } from "./playlists.controller";
import { PlaylistsService } from "./playlists.service";

@Module({
  imports: [
    AuthModule,
    MulterModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => ({ limits: { fileSize: c.maxUploadBytes, files: 1, fields: 1, fieldSize: 16 * 1024 } }),
    }),
  ],
  controllers: [PlaylistsController],
  providers: [PlaylistsService, PlaylistWorker],
})
export class PlaylistsModule {}

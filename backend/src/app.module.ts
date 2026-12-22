import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ConfigModule } from "./config/config.module";
import { PrismaModule } from "./prisma/prisma.module";
import { MlModule } from "./ml/ml.module";
import { AuthModule } from "./auth/auth.module";
import { AnalysesModule } from "./analyses/analyses.module";
import { PlaylistsModule } from "./playlists/playlists.module";
import { StorageModule } from "./storage/storage.module";
import { HealthController } from "./health.controller";

@Module({
  imports: [
    ConfigModule,
    // Default: 120 requests per minute per client; auth and upload routes set tighter limits.
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
    PrismaModule,
    MlModule,
    StorageModule,
    AuthModule,
    AnalysesModule,
    PlaylistsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}

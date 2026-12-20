import { Controller, Get, HttpStatus, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { PrismaService } from "./prisma/prisma.service";
import { MlClient } from "./ml/ml.client";

@ApiTags("health")
@SkipThrottle()
@Controller("health")
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ml: MlClient,
  ) {}

  @Get()
  @ApiOperation({ summary: "Database and ML service reachability" })
  async check(@Res({ passthrough: true }) res: Response) {
    const database = await this.prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
    const mlService = await this.ml.isHealthy();
    // The API is usable for login and history without the ML service, so only the database decides 503.
    if (!database) res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: database ? "ok" : "unavailable", database, mlService };
  }
}

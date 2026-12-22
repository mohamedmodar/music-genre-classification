import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { PrismaService } from "../prisma/prisma.service";
import { AppError } from "../common/app-error";

/** A refresh token re-presented within this window after rotation is treated as a race, not theft. */
const REUSE_GRACE_MS = 20_000;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  signAccess(userId: string): string {
    return this.jwt.sign({ sub: userId }, { expiresIn: this.config.ACCESS_TOKEN_TTL_SEC });
  }

  /** Starts a new session (new token family). */
  async issue(userId: string): Promise<IssuedTokens> {
    return this.createRefresh(userId, randomUUID());
  }

  /** Exchanges a refresh token for a new pair, revoking the old one. Returns the owner's id. */
  async rotate(presented: string | undefined): Promise<IssuedTokens & { userId: string }> {
    if (!presented) throw AppError.unauthorized("Your session has ended. Log in again.");
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(presented) } });
    if (!row) throw AppError.unauthorized("Your session has ended. Log in again.");

    if (row.revokedAt) {
      const recentRotation = row.replacedById && Date.now() - row.revokedAt.getTime() < REUSE_GRACE_MS;
      if (!recentRotation) {
        // A revoked token came back: assume it was stolen and end every session in its family.
        await this.prisma.refreshToken.updateMany({
          where: { familyId: row.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      throw AppError.unauthorized("Your session has ended. Log in again.");
    }
    if (row.expiresAt <= new Date()) throw AppError.unauthorized("Your session has expired. Log in again.");

    const next = await this.createRefresh(row.userId, row.familyId);
    // Conditional update: if a parallel request rotated this token first, count is 0 and we back out.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: next.id },
    });
    if (count === 0) {
      await this.prisma.refreshToken.delete({ where: { id: next.id } });
      throw AppError.unauthorized("Your session has ended. Log in again.");
    }
    return { ...next, userId: row.userId };
  }

  /** Ends the session the token belongs to. Unknown tokens are ignored. */
  async revokeFamily(presented: string | undefined): Promise<void> {
    if (!presented) return;
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(presented) } });
    if (!row) return;
    await this.prisma.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async createRefresh(userId: string, familyId: string): Promise<IssuedTokens & { id: string }> {
    const refreshToken = randomBytes(32).toString("base64url");
    const refreshExpiresAt = new Date(Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const row = await this.prisma.refreshToken.create({
      data: { userId, familyId, tokenHash: sha256(refreshToken), expiresAt: refreshExpiresAt },
    });
    return { id: row.id, accessToken: this.signAccess(userId), refreshToken, refreshExpiresAt };
  }
}

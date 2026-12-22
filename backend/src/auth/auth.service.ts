import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, type User } from "@prisma/client";
import * as argon2 from "argon2";
import { PrismaService } from "../prisma/prisma.service";
import { AppError } from "../common/app-error";
import type { LoginInput, RegisterInput } from "./auth.schemas";
import { type IssuedTokens, TokenService } from "./token.service";

export interface PublicUser {
  id: string;
  email: string;
  createdAt: string;
}

export const toPublicUser = (u: User): PublicUser => ({ id: u.id, email: u.email, createdAt: u.createdAt.toISOString() });

// OWASP-recommended argon2id parameters (19 MiB, 2 iterations).
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class AuthService {
  /** Verified against when the email is unknown, so both paths take the same time. */
  private dummyHash: Promise<string> = argon2.hash("timing-equaliser", HASH_OPTIONS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterInput): Promise<{ user: PublicUser; tokens: IssuedTokens }> {
    const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);
    try {
      const user = await this.prisma.user.create({ data: { email: input.email, passwordHash } });
      return { user: toPublicUser(user), tokens: await this.tokens.issue(user.id) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new AppError(HttpStatus.CONFLICT, "EMAIL_TAKEN", "An account with this email already exists. Log in instead.");
      }
      throw e;
    }
  }

  async login(input: LoginInput): Promise<{ user: PublicUser; tokens: IssuedTokens }> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await argon2.verify(user?.passwordHash ?? (await this.dummyHash), input.password);
    if (!user || !ok) throw AppError.unauthorized("That email and password don't match an account.");
    return { user: toPublicUser(user), tokens: await this.tokens.issue(user.id) };
  }

  async refresh(presented: string | undefined): Promise<{ user: PublicUser; tokens: IssuedTokens }> {
    const { userId, ...tokens } = await this.tokens.rotate(presented);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw AppError.unauthorized();
    return { user: toPublicUser(user), tokens };
  }

  logout(presented: string | undefined): Promise<void> {
    return this.tokens.revokeFamily(presented);
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw AppError.unauthorized();
    return toPublicUser(user);
  }
}

import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiCookieAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { z } from "zod";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { type LoginInput, loginSchema, type RegisterInput, registerSchema } from "./auth.schemas";
import { AuthService, type PublicUser } from "./auth.service";
import { type AuthUser, CurrentUser, JwtAuthGuard } from "./jwt-auth.guard";
import type { IssuedTokens } from "./token.service";

export const REFRESH_COOKIE = "tt_refresh";
const COOKIE_PATH = "/api/v1/auth";
const authLimit = { default: { limit: 10, ttl: 60_000 } };

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post("register")
  @Throttle(authLimit)
  @ApiOperation({ summary: "Create an account and start a session" })
  @ApiBody({ schema: z.toJSONSchema(registerSchema, { io: "input" }) as object })
  @ApiResponse({ status: 201, description: "{ data: { user, accessToken } } and the refresh cookie" })
  @ApiResponse({ status: 409, description: "EMAIL_TAKEN" })
  async register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterInput, @Res({ passthrough: true }) res: Response) {
    const { user, tokens } = await this.auth.register(body);
    return this.startSession(res, user, tokens);
  }

  @Post("login")
  @HttpCode(200)
  @Throttle(authLimit)
  @ApiOperation({ summary: "Log in and start a session" })
  @ApiBody({ schema: z.toJSONSchema(loginSchema, { io: "input" }) as object })
  @ApiResponse({ status: 200, description: "{ data: { user, accessToken } } and the refresh cookie" })
  @ApiResponse({ status: 401, description: "UNAUTHORIZED: wrong email or password" })
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput, @Res({ passthrough: true }) res: Response) {
    const { user, tokens } = await this.auth.login(body);
    return this.startSession(res, user, tokens);
  }

  @Post("refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiOperation({ summary: "Exchange the refresh cookie for a new access token (the cookie is rotated)" })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const { user, tokens } = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]);
      return this.startSession(res, user, tokens);
    } catch (e) {
      this.clearCookie(res);
      throw e;
    }
  }

  @Post("logout")
  @HttpCode(204)
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiOperation({ summary: "End the current session" })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    this.clearCookie(res);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "The signed-in user" })
  async me(@CurrentUser() user: AuthUser) {
    return { user: await this.auth.me(user.id) };
  }

  private startSession(res: Response, user: PublicUser, tokens: IssuedTokens) {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      secure: this.config.COOKIE_SECURE,
      sameSite: "strict",
      path: COOKIE_PATH,
      expires: tokens.refreshExpiresAt,
    });
    return { user, accessToken: tokens.accessToken };
  }

  private clearCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: this.config.COOKIE_SECURE, sameSite: "strict", path: COOKIE_PATH });
  }
}

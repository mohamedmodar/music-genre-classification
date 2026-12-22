import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { PageResult } from "../common/response.interceptor";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AppError } from "../common/app-error";
import { type AuthUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { GENRES } from "../ml/ml.client";
import { type CorrectGenre, correctGenreSchema, idSchema, type ListQuery, listQuerySchema } from "./analyses.schemas";
import { AnalysesService } from "./analyses.service";

/** Invalid ids get the same 404 as missing ones. */
const validId = (id: string) => {
  if (!idSchema.safeParse(id).success) throw AppError.notFound("This analysis");
  return id;
};

@ApiTags("analyses")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("analyses")
export class AnalysesController {
  constructor(private readonly analyses: AnalysesService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor("file"))
  @ApiOperation({ summary: "Upload an audio file and classify its genre" })
  @ApiConsumes("multipart/form-data")
  @ApiBody({ schema: { type: "object", required: ["file"], properties: { file: { type: "string", format: "binary" } } } })
  @ApiResponse({ status: 201, description: "The completed analysis with all genre scores and slices" })
  @ApiResponse({ status: 413, description: "FILE_TOO_LARGE" })
  @ApiResponse({ status: 415, description: "UNSUPPORTED_MEDIA" })
  @ApiResponse({ status: 422, description: "AUDIO_UNREADABLE, AUDIO_TOO_SHORT or AUDIO_TOO_LONG" })
  @ApiResponse({ status: 503, description: "ML_UNAVAILABLE" })
  create(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.analyses.create(user.id, file);
  }

  @Get()
  @ApiOperation({ summary: "Your analyses, paginated" })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number, description: "1-50, default 10" })
  @ApiQuery({ name: "genre", required: false, enum: GENRES })
  @ApiQuery({ name: "status", required: false, enum: ["queued", "processing", "completed", "failed"] })
  @ApiQuery({ name: "sort", required: false, enum: ["createdAt:desc", "createdAt:asc", "confidence:desc"] })
  async list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listQuerySchema)) query: ListQuery) {
    const { items, meta } = await this.analyses.list(user.id, query);
    return new PageResult(items, meta);
  }

  // Declared before ":id" so "stats" isn't read as an id.
  @Get("stats")
  @ApiOperation({ summary: "Totals, most common genre, genre distribution and recent analyses" })
  stats(@CurrentUser() user: AuthUser) {
    return this.analyses.stats(user.id);
  }

  @Get(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "One of your analyses" })
  @ApiResponse({ status: 404, description: "NOT_FOUND (also for other users' analyses)" })
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.analyses.get(user.id, validId(id));
  }

  @Patch(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "Set your own genre for an analysis, or clear it with null" })
  @ApiBody({ schema: { type: "object", required: ["correctedGenre"], properties: { correctedGenre: { type: "string", enum: [...GENRES], nullable: true } } } })
  @ApiResponse({ status: 409, description: "NOT_READY: the track hasn't been analyzed" })
  correct(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(new ZodValidationPipe(correctGenreSchema)) body: CorrectGenre) {
    return this.analyses.correctGenre(user.id, validId(id), body.correctedGenre);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "Delete one of your analyses" })
  @ApiResponse({ status: 404, description: "NOT_FOUND (also for other users' analyses)" })
  async remove(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<void> {
    await this.analyses.remove(user.id, validId(id));
  }
}

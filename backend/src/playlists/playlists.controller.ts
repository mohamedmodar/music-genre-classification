import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { idSchema } from "../analyses/analyses.schemas";
import { type AuthUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { AppError } from "../common/app-error";
import { PageResult } from "../common/response.interceptor";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import {
  type CreatePlaylist, createPlaylistSchema, type ListPlaylists, listPlaylistsSchema, type TrackFields, trackFieldsSchema,
} from "./playlists.schemas";
import { PlaylistsService } from "./playlists.service";

/** Invalid ids get the same 404 as missing ones. */
const validId = (id: string) => {
  if (!idSchema.safeParse(id).success) throw AppError.notFound("This playlist");
  return id;
};

@ApiTags("playlists")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("playlists")
export class PlaylistsController {
  constructor(private readonly playlists: PlaylistsService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Create an empty playlist" })
  @ApiBody({ schema: { type: "object", required: ["name"], properties: { name: { type: "string", maxLength: 100 } } } })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createPlaylistSchema)) body: CreatePlaylist) {
    return this.playlists.create(user.id, body.name);
  }

  @Get()
  @ApiOperation({ summary: "Your playlists with their progress, newest first" })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number, description: "1-50, default 10" })
  async list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listPlaylistsSchema)) query: ListPlaylists) {
    const { items, meta } = await this.playlists.list(user.id, query);
    return new PageResult(items, meta);
  }

  @Get(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "One playlist with all its tracks; poll this for progress" })
  @ApiResponse({ status: 404, description: "NOT_FOUND (also for other users' playlists)" })
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.playlists.get(user.id, validId(id));
  }

  @Post(":id/tracks")
  @HttpCode(202)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor("file"))
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "Upload one track and queue it for classification" })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "string", format: "binary" },
        path: { type: "string", description: "Path inside the picked folder, kept for exported playlists" },
      },
    },
  })
  @ApiResponse({ status: 202, description: "The queued track" })
  @ApiResponse({ status: 409, description: "PLAYLIST_FULL or QUEUE_FULL" })
  @ApiResponse({ status: 413, description: "FILE_TOO_LARGE" })
  @ApiResponse({ status: 415, description: "UNSUPPORTED_MEDIA" })
  addTrack(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(trackFieldsSchema)) body: TrackFields,
  ) {
    return this.playlists.addTrack(user.id, validId(id), file, body.path);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "Delete a playlist with all its tracks and results" })
  @ApiResponse({ status: 404, description: "NOT_FOUND (also for other users' playlists)" })
  async remove(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<void> {
    await this.playlists.remove(user.id, validId(id));
  }
}

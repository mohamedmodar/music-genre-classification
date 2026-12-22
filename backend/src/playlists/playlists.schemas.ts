import { z } from "zod";

export const createPlaylistSchema = z.object({
  name: z.string().trim().min(1, "Give the playlist a name.").max(100, "Use 100 characters or fewer for the name."),
});
export type CreatePlaylist = z.infer<typeof createPlaylistSchema>;

export const listPlaylistsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});
export type ListPlaylists = z.infer<typeof listPlaylistsSchema>;

export const trackFieldsSchema = z.object({ path: z.string().max(4096).optional() });
export type TrackFields = z.infer<typeof trackFieldsSchema>;

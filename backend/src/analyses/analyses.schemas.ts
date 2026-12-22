import { z } from "zod";
import { GENRES } from "../ml/ml.client";

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  genre: z.enum(GENRES).optional(),
  status: z.enum(["queued", "processing", "completed", "failed"]).optional(),
  sort: z.enum(["createdAt:desc", "createdAt:asc", "confidence:desc"]).default("createdAt:desc"),
});

export type ListQuery = z.infer<typeof listQuerySchema>;

export const correctGenreSchema = z.object({ correctedGenre: z.enum(GENRES).nullable() });
export type CorrectGenre = z.infer<typeof correctGenreSchema>;

export const idSchema = z.uuid();

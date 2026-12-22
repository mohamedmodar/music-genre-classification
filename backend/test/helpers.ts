import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { MlClient, type MlPrediction } from "../src/ml/ml.client";
import { PrismaService } from "../src/prisma/prisma.service";
import { TokenService } from "../src/auth/token.service";

export const API = "/api/v1";

export type FakeMl = { predict: jest.Mock<Promise<MlPrediction>, [Buffer, string, { excerptSec?: number }?]>; isHealthy: jest.Mock<Promise<boolean>, []> };

export function fakePrediction(genre: MlPrediction["predictedGenre"] = "rock", slices = 3): MlPrediction {
  const others = ["blues", "classical", "country", "disco", "hiphop", "jazz", "metal", "pop", "reggae", "rock"].filter((g) => g !== genre);
  return {
    predictedGenre: genre,
    confidence: 0.55,
    predictions: [{ genre, confidence: 0.55 }, ...others.map((g) => ({ genre: g as MlPrediction["predictedGenre"], confidence: 0.05 }))],
    segments: Array.from({ length: slices }, (_, i) => ({ index: i, startSec: i * 3, endSec: i * 3 + 3, genre, confidence: 0.6 })),
    modelVersion: "test-model",
    durationSec: slices * 3 + 0.5,
  };
}

/** The real application with the ML client swapped for a mock (unless `realMl`). */
export async function createTestApp(opts: { realMl?: boolean } = {}) {
  const ml: FakeMl = {
    predict: jest.fn<Promise<MlPrediction>, [Buffer, string, { excerptSec?: number }?]>(async () => fakePrediction()),
    isHealthy: jest.fn<Promise<boolean>, []>(async () => true),
  };
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (!opts.realMl) builder = builder.overrideProvider(MlClient).useValue(ml);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  return { app, ml, prisma, http: () => request(app.getHttpServer()) };
}

export async function resetDb(prisma: PrismaService) {
  await prisma.$executeRawUnsafe('TRUNCATE "AnalysisSegment", "Prediction", "Analysis", "RefreshToken", "User" CASCADE');
}

let counter = 0;
export const uniqueEmail = (tag = "user") => `${tag}${Date.now()}${counter++}@example.test`;
export const PASSWORD = "correct horse battery";

/** Registers a user and returns its access token and refresh cookie. */
export async function signUp(http: () => request.Agent | ReturnType<typeof request>, email = uniqueEmail()) {
  const res = await (http() as ReturnType<typeof request>).post(`${API}/auth/register`).send({ email, password: PASSWORD }).expect(201);
  return { email, token: res.body.data.accessToken as string, cookie: refreshCookie(res), userId: res.body.data.user.id as string };
}

export function refreshCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"] as unknown as string[] | undefined;
  const c = raw?.find((v) => v.startsWith("tt_refresh="));
  if (!c) throw new Error("no refresh cookie set");
  return c.split(";")[0]!;
}

/** A small valid WAV (mono 16-bit, 22.05 kHz tone). */
export function wavBuffer(seconds = 4, sr = 22_050): Buffer {
  const n = Math.round(seconds * sr);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / sr)), 44 + i * 2);
  return b;
}

/**
 * Creates a user straight in the database and issues it a session. For tests whose subject isn't
 * registration, so they don't trip the register rate limit (which auth.e2e.spec.ts covers).
 */
export async function createUser(app: NestExpressApplication) {
  const prisma = app.get(PrismaService);
  const user = await prisma.user.create({ data: { email: uniqueEmail("seed"), passwordHash: "not-used-in-these-tests" } });
  const tokens = await app.get(TokenService).issue(user.id);
  return { email: user.email, token: tokens.accessToken, userId: user.id };
}

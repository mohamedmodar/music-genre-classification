import { AnalysisStatus, type Genre } from "@prisma/client";
import { AppError } from "../src/common/app-error";
import { mlUnavailable } from "../src/ml/ml.client";
import { API, createTestApp, createUser, fakePrediction, resetDb, wavBuffer } from "./helpers";

describe("analyses (e2e)", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let alice: Awaited<ReturnType<typeof createUser>>;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    process.env.MAX_UPLOAD_MB = "1";
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(t.prisma);
    t.ml.predict.mockReset().mockResolvedValue(fakePrediction("jazz", 4));
    alice = await createUser(t.app);
  });
  afterAll(async () => {
    delete process.env.MAX_UPLOAD_MB;
    await t.app.close();
  });

  const upload = (token: string, data: Buffer, name = "song.wav") =>
    t.http().post(`${API}/analyses`).set(auth(token)).attach("file", data, name);

  /** Inserts a completed analysis directly, for list/stats tests. */
  const seed = (userId: string, genre: Genre, confidence: number, minutesAgo: number) =>
    t.prisma.analysis.create({
      data: {
        userId, originalFilename: `${genre}.wav`, fileSize: 1000, durationSec: 30, predictedGenre: genre,
        topConfidence: confidence, modelVersion: "seed", status: AnalysisStatus.COMPLETED,
        createdAt: new Date(Date.now() - minutesAgo * 60_000),
      },
    });

  describe("upload", () => {
    it("classifies a valid file and stores every score and slice", async () => {
      const res = await upload(alice.token, wavBuffer(), "مقطع.wav").expect(201);
      const a = res.body.data;
      expect(a).toMatchObject({ predictedGenre: "jazz", status: "completed", originalFilename: "مقطع.wav", modelVersion: "test-model" });
      expect(a.predictions).toHaveLength(10);
      expect(a.predictions[0].genre).toBe("jazz");
      expect(a.segments.map((s: { index: number }) => s.index)).toEqual([0, 1, 2, 3]);
      expect(t.ml.predict).toHaveBeenCalledTimes(1);
      expect(await t.prisma.prediction.count({ where: { analysisId: a.id } })).toBe(10);
    });

    it("returns the result when saving it was committed but reported as failed", async () => {
      const realTransaction = t.prisma.$transaction.bind(t.prisma);
      const spy = jest.spyOn(t.prisma, "$transaction").mockImplementationOnce((async (fn: never, opts: never) => {
        await realTransaction(fn, opts);
        throw new Error("Transaction already closed: A commit cannot be executed on an expired transaction.");
      }) as never);
      const res = await upload(alice.token, wavBuffer()).expect(201);
      spy.mockRestore();
      expect(res.body.data).toMatchObject({ status: "completed", predictedGenre: "jazz" });
      expect(res.body.data.predictions).toHaveLength(10);
    });

    it("records a failure when saving the result really fails", async () => {
      jest.spyOn(t.prisma, "$transaction").mockRejectedValueOnce(new Error("connection lost"));
      await upload(alice.token, wavBuffer()).expect(500);
      expect(await t.prisma.analysis.findMany({ select: { status: true, errorCode: true } })).toEqual([{ status: "FAILED", errorCode: "INTERNAL_ERROR" }]);
    });

    it("requires authentication", async () => {
      await t.http().post(`${API}/analyses`).attach("file", wavBuffer(), "a.wav").expect(401);
      expect(t.ml.predict).not.toHaveBeenCalled();
    });

    it("rejects a missing file, an empty file and a non-audio file without calling the model", async () => {
      expect((await t.http().post(`${API}/analyses`).set(auth(alice.token)).expect(400)).body.error.code).toBe("VALIDATION_ERROR");
      expect((await upload(alice.token, Buffer.alloc(0)).expect(400)).body.error.code).toBe("AUDIO_EMPTY");
      expect((await upload(alice.token, Buffer.from("%PDF-1.7 renamed"), "x.mp3").expect(415)).body.error.code).toBe("UNSUPPORTED_MEDIA");
      expect(t.ml.predict).not.toHaveBeenCalled();
    });

    it("rejects files over the size limit", async () => {
      const res = await upload(alice.token, wavBuffer(30)).expect(413); // ~1.3 MB > 1 MB test limit
      expect(res.body.error.code).toBe("FILE_TOO_LARGE");
    });

    it("passes the model's audio errors through and records the failure", async () => {
      t.ml.predict.mockRejectedValue(new AppError(422, "AUDIO_TOO_SHORT", "The audio is 2.0 s long; at least 3 s is needed."));
      const res = await upload(alice.token, wavBuffer(2)).expect(422);
      expect(res.body.error).toEqual({ code: "AUDIO_TOO_SHORT", message: "The audio is 2.0 s long; at least 3 s is needed." });
      const row = await t.prisma.analysis.findFirstOrThrow({ where: { userId: alice.userId } });
      expect(row).toMatchObject({ status: "FAILED", errorCode: "AUDIO_TOO_SHORT", predictedGenre: null });
    });

    it("returns 503 when the ML service is down and stores no partial result", async () => {
      t.ml.predict.mockRejectedValue(mlUnavailable());
      const res = await upload(alice.token, wavBuffer()).expect(503);
      expect(res.body.error.code).toBe("ML_UNAVAILABLE");
      const row = await t.prisma.analysis.findFirstOrThrow({ where: { userId: alice.userId } });
      expect(row.status).toBe("FAILED");
      expect(await t.prisma.prediction.count()).toBe(0);
    });

    it("hides unexpected errors", async () => {
      t.ml.predict.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:8000"));
      const res = await upload(alice.token, wavBuffer()).expect(500);
      expect(res.body.error.code).toBe("INTERNAL_ERROR");
      expect(res.text).not.toContain("ECONNREFUSED");
    });
  });

  describe("history", () => {
    it("paginates newest first", async () => {
      for (let i = 0; i < 12; i++) await seed(alice.userId, "rock", 0.5, i);
      const p1 = await t.http().get(`${API}/analyses?pageSize=5`).set(auth(alice.token)).expect(200);
      expect(p1.body.meta).toEqual({ page: 1, pageSize: 5, total: 12, totalPages: 3 });
      expect(p1.body.data).toHaveLength(5);
      const p3 = await t.http().get(`${API}/analyses?pageSize=5&page=3`).set(auth(alice.token)).expect(200);
      expect(p3.body.data).toHaveLength(2);
      const times = p1.body.data.map((a: { createdAt: string }) => a.createdAt);
      expect([...times].sort().reverse()).toEqual(times);
    });

    it("filters by genre and status, and sorts by confidence", async () => {
      await seed(alice.userId, "rock", 0.4, 3);
      await seed(alice.userId, "jazz", 0.9, 2);
      await seed(alice.userId, "jazz", 0.6, 1);
      await t.prisma.analysis.create({ data: { userId: alice.userId, originalFilename: "bad.wav", fileSize: 10, status: "FAILED", errorCode: "AUDIO_UNREADABLE" } });

      const jazz = await t.http().get(`${API}/analyses?genre=jazz`).set(auth(alice.token)).expect(200);
      expect(jazz.body.meta.total).toBe(2);
      const failed = await t.http().get(`${API}/analyses?status=failed`).set(auth(alice.token)).expect(200);
      expect(failed.body.data.map((a: { originalFilename: string }) => a.originalFilename)).toEqual(["bad.wav"]);
      const byConf = await t.http().get(`${API}/analyses?sort=confidence:desc`).set(auth(alice.token)).expect(200);
      expect(byConf.body.data.map((a: { topConfidence: number | null }) => a.topConfidence)).toEqual([0.9, 0.6, 0.4, null]);
    });

    it("rejects invalid query parameters", async () => {
      for (const q of ["pageSize=500", "page=0", "genre=kpop", "sort=name"]) {
        const res = await t.http().get(`${API}/analyses?${q}`).set(auth(alice.token)).expect(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
      }
    });

    it("computes stats from completed analyses only", async () => {
      await seed(alice.userId, "rock", 0.5, 3);
      await seed(alice.userId, "rock", 0.5, 2);
      await seed(alice.userId, "pop", 0.5, 1);
      await t.prisma.analysis.create({ data: { userId: alice.userId, originalFilename: "bad.wav", fileSize: 10, status: "FAILED" } });
      const res = await t.http().get(`${API}/analyses/stats`).set(auth(alice.token)).expect(200);
      const s = res.body.data;
      expect(s.totalAnalyses).toBe(3);
      expect(s.topGenre).toEqual({ genre: "rock", count: 2 });
      expect(s.genreDistribution).toHaveLength(10);
      expect(s.genreDistribution.find((d: { genre: string }) => d.genre === "pop").count).toBe(1);
      expect(s.recent).toHaveLength(4);
    });

    it("returns empty stats for a new user", async () => {
      const res = await t.http().get(`${API}/analyses/stats`).set(auth(alice.token)).expect(200);
      expect(res.body.data).toMatchObject({ totalAnalyses: 0, topGenre: null, recent: [] });
    });
  });

  describe("details, deletion and ownership", () => {
    it("gets and deletes your own analysis", async () => {
      const id = (await upload(alice.token, wavBuffer()).expect(201)).body.data.id;
      const got = await t.http().get(`${API}/analyses/${id}`).set(auth(alice.token)).expect(200);
      expect(got.body.data.segments).toHaveLength(4);
      await t.http().delete(`${API}/analyses/${id}`).set(auth(alice.token)).expect(204);
      await t.http().get(`${API}/analyses/${id}`).set(auth(alice.token)).expect(404);
      expect(await t.prisma.prediction.count({ where: { analysisId: id } })).toBe(0); // cascaded
    });

    it("never lets another user read, list or delete it", async () => {
      const id = (await upload(alice.token, wavBuffer()).expect(201)).body.data.id;
      const bob = await createUser(t.app);
      const read = await t.http().get(`${API}/analyses/${id}`).set(auth(bob.token)).expect(404);
      expect(read.body.error.code).toBe("NOT_FOUND");
      await t.http().delete(`${API}/analyses/${id}`).set(auth(bob.token)).expect(404);
      const list = await t.http().get(`${API}/analyses`).set(auth(bob.token)).expect(200);
      expect(list.body.meta.total).toBe(0);
      const stats = await t.http().get(`${API}/analyses/stats`).set(auth(bob.token)).expect(200);
      expect(stats.body.data.totalAnalyses).toBe(0);
      await t.http().get(`${API}/analyses/${id}`).set(auth(alice.token)).expect(200); // untouched
    });

    it("treats malformed ids as not found", async () => {
      await t.http().get(`${API}/analyses/../../etc/passwd`).set(auth(alice.token)).expect(404);
      await t.http().get(`${API}/analyses/123`).set(auth(alice.token)).expect(404);
    });
  });
});

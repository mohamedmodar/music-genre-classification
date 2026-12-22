import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { HttpStatus } from "@nestjs/common";
import { AnalysisStatus } from "@prisma/client";
import { AppError } from "../src/common/app-error";
import { mlUnavailable } from "../src/ml/ml.client";
import { PlaylistWorker } from "../src/playlists/playlist.worker";
import { PendingAudioStore } from "../src/storage/pending-audio.store";
import { API, createTestApp, createUser, fakePrediction, resetDb, wavBuffer } from "./helpers";

// The background loops are off in tests (WORKER_ENABLED=false); runOnce() drives the worker step by step.
describe("playlists (e2e)", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let alice: Awaited<ReturnType<typeof createUser>>;
  let worker: PlaylistWorker;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const waitingFiles = () => (existsSync(process.env.UPLOAD_DIR!) ? readdirSync(process.env.UPLOAD_DIR!) : []);

  beforeAll(async () => {
    process.env.PLAYLIST_MAX_TRACKS = "4";
    t = await createTestApp();
    worker = t.app.get(PlaylistWorker);
  });
  beforeEach(async () => {
    await resetDb(t.prisma);
    await t.app.get(PendingAudioStore).remove(...waitingFiles());
    t.ml.predict.mockReset().mockResolvedValue(fakePrediction("jazz", 4));
    alice = await createUser(t.app);
  });
  afterAll(async () => {
    delete process.env.PLAYLIST_MAX_TRACKS;
    await t.app.close();
  });

  const createPlaylist = async (token = alice.token, name = "Road trip") =>
    (await t.http().post(`${API}/playlists`).set(auth(token)).send({ name }).expect(201)).body.data.id as string;
  const addTrack = (id: string, name = "song.wav", data = wavBuffer(), path?: string, token = alice.token) => {
    const req = t.http().post(`${API}/playlists/${id}/tracks`).set(auth(token));
    if (path) void req.field("path", path);
    return req.attach("file", data, name);
  };
  const getPlaylist = async (id: string) => (await t.http().get(`${API}/playlists/${id}`).set(auth(alice.token)).expect(200)).body.data;
  const drain = async () => {
    while (await worker.runOnce());
  };
  const makeDue = () => t.prisma.analysis.updateMany({ data: { nextAttemptAt: new Date(0) } });

  it("queues uploads at once, then classifies them in the background and deletes the audio", async () => {
    const id = await createPlaylist();
    const res = await addTrack(id, "أغنية.wav", wavBuffer(), "Album/أغنية.wav").expect(202);
    expect(res.body.data).toMatchObject({ status: "queued", originalFilename: "أغنية.wav", sourcePath: "Album/أغنية.wav", playlistId: id, predictedGenre: null });
    expect(t.ml.predict).not.toHaveBeenCalled();
    expect(waitingFiles()).toEqual([res.body.data.id]);

    await drain();
    expect(t.ml.predict).toHaveBeenCalledWith(expect.any(Buffer), "أغنية.wav", { excerptSec: 30 });
    const p = await getPlaylist(id);
    expect(p.counts).toEqual({ total: 1, queued: 0, processing: 0, completed: 1, failed: 0, unsure: 0 });
    expect(p.tracks[0]).toMatchObject({ status: "completed", predictedGenre: "jazz", unsure: false });
    expect(waitingFiles()).toEqual([]);
    // The full analysis, with scores and slices, is available like any other.
    const detail = await t.http().get(`${API}/analyses/${p.tracks[0].id}`).set(auth(alice.token)).expect(200);
    expect(detail.body.data.predictions).toHaveLength(10);
    expect(detail.body.data.segments).toHaveLength(4);
  });

  it("deletes the audio when the result was committed but reported as failed", async () => {
    const id = await createPlaylist();
    await addTrack(id).expect(202);
    const realTransaction = t.prisma.$transaction.bind(t.prisma);
    const spy = jest.spyOn(t.prisma, "$transaction").mockImplementationOnce((async (fn: never, opts: never) => {
      await realTransaction(fn, opts);
      throw new Error("Transaction already closed: A commit cannot be executed on an expired transaction.");
    }) as never);
    await drain();
    spy.mockRestore();
    expect((await getPlaylist(id)).tracks[0]).toMatchObject({ status: "completed", predictedGenre: "jazz" });
    expect(waitingFiles()).toEqual([]);
  });

  it("keeps going when one track is damaged", async () => {
    const id = await createPlaylist();
    for (const n of ["a.wav", "b.wav", "c.wav"]) await addTrack(id, n).expect(202);
    t.ml.predict.mockImplementation(async (_b, name) => {
      if (name === "b.wav") throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, "AUDIO_UNREADABLE", "damaged");
      return fakePrediction("rock");
    });
    await drain();
    const p = await getPlaylist(id);
    expect(p.tracks.map((x: { status: string }) => x.status)).toEqual(["completed", "failed", "completed"]);
    expect(p.tracks[1].errorCode).toBe("AUDIO_UNREADABLE");
    expect(waitingFiles()).toEqual([]);
  });

  it("waits and retries while the ML service is down, then gives up after five attempts", async () => {
    const id = await createPlaylist();
    await addTrack(id).expect(202);
    t.ml.predict.mockRejectedValue(mlUnavailable());

    expect(await worker.runOnce()).toBe(true);
    expect((await getPlaylist(id)).tracks[0].status).toBe("queued");
    expect(await worker.runOnce()).toBe(false); // not due yet: it backs off
    expect(waitingFiles()).toHaveLength(1);

    for (let attempt = 2; attempt <= 5; attempt++) {
      await makeDue();
      expect(await worker.runOnce()).toBe(true);
    }
    expect((await getPlaylist(id)).tracks[0]).toMatchObject({ status: "failed", errorCode: "ML_UNAVAILABLE" });
    expect(waitingFiles()).toEqual([]);
  });

  it("recovers when the ML service comes back", async () => {
    const id = await createPlaylist();
    await addTrack(id).expect(202);
    t.ml.predict.mockRejectedValueOnce(mlUnavailable());
    await worker.runOnce();
    await makeDue();
    await drain();
    expect((await getPlaylist(id)).counts.completed).toBe(1);
  });

  it("hands each track to only one worker", async () => {
    const id = await createPlaylist();
    for (const n of ["a.wav", "b.wav", "c.wav"]) await addTrack(id, n).expect(202);
    const results = await Promise.all(Array.from({ length: 6 }, () => worker.runOnce()));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(t.ml.predict).toHaveBeenCalledTimes(3);
    expect((await getPlaylist(id)).counts.completed).toBe(3);
  });

  it("picks up tracks left behind by a crash, but not ones still being worked on", async () => {
    const id = await createPlaylist();
    const track = (await addTrack(id).expect(202)).body.data.id;
    await t.prisma.analysis.update({ where: { id: track }, data: { status: AnalysisStatus.PROCESSING, lockedAt: new Date(), attempts: 1 } });
    expect(await worker.runOnce()).toBe(false);
    await t.prisma.analysis.update({ where: { id: track }, data: { lockedAt: new Date(Date.now() - 10 * 60_000) } });
    expect(await worker.runOnce()).toBe(true);
    expect((await getPlaylist(id)).counts.completed).toBe(1);
  });

  it("never touches a single upload that is being classified inside its request", async () => {
    await t.prisma.analysis.create({ data: { userId: alice.userId, originalFilename: "x.wav", fileSize: 1, status: AnalysisStatus.PROCESSING } });
    expect(await worker.runOnce()).toBe(false);
  });

  it("drops the result when the playlist is deleted during classification", async () => {
    const id = await createPlaylist();
    await addTrack(id).expect(202);
    t.ml.predict.mockImplementation(async () => {
      await t.http().delete(`${API}/playlists/${id}`).set(auth(alice.token)).expect(204);
      return fakePrediction("pop");
    });
    expect(await worker.runOnce()).toBe(true);
    expect(await t.prisma.analysis.count()).toBe(0);
    expect(await t.prisma.prediction.count()).toBe(0);
    expect(waitingFiles()).toEqual([]);
  });

  it("enforces the track limit, also for parallel uploads", async () => {
    const id = await createPlaylist();
    const statuses = await Promise.all(Array.from({ length: 7 }, async (_, i) => (await addTrack(id, `${i}.wav`)).status));
    expect(statuses.filter((s) => s === 202)).toHaveLength(4);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);
    expect((await addTrack(id).expect(409)).body.error.code).toBe("PLAYLIST_FULL");
    expect(waitingFiles()).toHaveLength(4); // rejected uploads leave nothing behind
  });

  it("rejects bad input", async () => {
    await t.http().post(`${API}/playlists`).send({ name: "x" }).expect(401);
    expect((await t.http().post(`${API}/playlists`).set(auth(alice.token)).send({ name: "  " }).expect(400)).body.error.code).toBe("VALIDATION_ERROR");
    const id = await createPlaylist();
    expect((await addTrack(id, "x.mp3", Buffer.from("%PDF-1.7 renamed")).expect(415)).body.error.code).toBe("UNSUPPORTED_MEDIA");
    expect((await t.http().post(`${API}/playlists/${id}/tracks`).set(auth(alice.token)).expect(400)).body.error.code).toBe("VALIDATION_ERROR");
    expect(waitingFiles()).toEqual([]);
  });

  it("files low-confidence tracks as not sure until the user picks a genre", async () => {
    const id = await createPlaylist();
    const track = (await addTrack(id).expect(202)).body.data.id;
    t.ml.predict.mockResolvedValue({ ...fakePrediction("rock"), confidence: 0.34 });
    await drain();
    expect(await getPlaylist(id)).toMatchObject({ counts: { unsure: 1 }, tracks: [{ unsure: true, predictedGenre: "rock" }] });

    const fix = (correctedGenre: string | null) => t.http().patch(`${API}/analyses/${track}`).set(auth(alice.token)).send({ correctedGenre });
    expect((await fix("pop").expect(200)).body.data).toMatchObject({ predictedGenre: "rock", correctedGenre: "pop" });
    expect(await getPlaylist(id)).toMatchObject({ counts: { unsure: 0 }, tracks: [{ unsure: false, correctedGenre: "pop" }] });

    // The user's choice wins in history filters and statistics.
    const total = async (g: string) => (await t.http().get(`${API}/analyses?genre=${g}`).set(auth(alice.token)).expect(200)).body.meta.total;
    expect([await total("pop"), await total("rock")]).toEqual([1, 0]);
    const stats = (await t.http().get(`${API}/analyses/stats`).set(auth(alice.token)).expect(200)).body.data;
    expect(stats.topGenre).toEqual({ genre: "pop", count: 1 });

    await fix(null).expect(200);
    expect((await getPlaylist(id)).counts.unsure).toBe(1);
    await fix("techno").expect(400);
  });

  it("can't correct a track that is still waiting", async () => {
    const track = (await addTrack(await createPlaylist()).expect(202)).body.data.id;
    const res = await t.http().patch(`${API}/analyses/${track}`).set(auth(alice.token)).send({ correctedGenre: "pop" }).expect(409);
    expect(res.body.error.code).toBe("NOT_READY");
  });

  it("removes the waiting audio when a queued track is deleted", async () => {
    const track = (await addTrack(await createPlaylist()).expect(202)).body.data.id;
    await t.http().delete(`${API}/analyses/${track}`).set(auth(alice.token)).expect(204);
    expect(waitingFiles()).toEqual([]);
  });

  it("lists playlists newest first with their progress", async () => {
    const first = await createPlaylist(alice.token, "First");
    const second = await createPlaylist(alice.token, "Second");
    await addTrack(first).expect(202);
    const res = await t.http().get(`${API}/playlists?pageSize=1`).set(auth(alice.token)).expect(200);
    expect(res.body.data.map((p: { id: string }) => p.id)).toEqual([second]);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    const page2 = await t.http().get(`${API}/playlists?pageSize=1&page=2`).set(auth(alice.token)).expect(200);
    expect(page2.body.data[0]).toMatchObject({ id: first, name: "First", counts: { total: 1, queued: 1 } });
  });

  it("never lets another user read, add to, correct or delete a playlist", async () => {
    const id = await createPlaylist();
    const track = (await addTrack(id).expect(202)).body.data.id;
    await drain();
    const bob = await createUser(t.app);
    await t.http().get(`${API}/playlists/${id}`).set(auth(bob.token)).expect(404);
    await addTrack(id, "x.wav", wavBuffer(), undefined, bob.token).expect(404);
    await t.http().delete(`${API}/playlists/${id}`).set(auth(bob.token)).expect(404);
    await t.http().patch(`${API}/analyses/${track}`).set(auth(bob.token)).send({ correctedGenre: "pop" }).expect(404);
    expect((await t.http().get(`${API}/playlists`).set(auth(bob.token)).expect(200)).body.data).toEqual([]);
    await t.http().get(`${API}/playlists/not-a-uuid`).set(auth(alice.token)).expect(404);
    expect((await getPlaylist(id)).counts.total).toBe(1);
    expect(waitingFiles()).toEqual([]);
  });

  it("cleans up orphaned audio but keeps audio that is still waiting", async () => {
    const track = (await addTrack(await createPlaylist()).expect(202)).body.data.id;
    await t.app.get(PendingAudioStore).write(randomUUID(), Buffer.from("left over"));
    expect(waitingFiles()).toHaveLength(2);
    await worker.removeOrphans(new Date(Date.now() + 60_000));
    expect(waitingFiles()).toEqual([track]);
  });
});

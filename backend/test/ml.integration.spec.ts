// Talks to the real ML service at ML_SERVICE_URL. Skipped (with a note) when it isn't running.
import { AppError } from "../src/common/app-error";
import { loadConfig } from "../src/config/config";
import { MlClient } from "../src/ml/ml.client";
import { wavBuffer } from "./helpers";

const client = new MlClient(loadConfig());
let up = false;

beforeAll(async () => {
  up = await client.isHealthy();
  if (!up) console.warn(`ML service not reachable at ${process.env.ML_SERVICE_URL ?? "http://localhost:8000"}; integration tests skipped.`);
});

describe("ML service integration", () => {
  it("returns a valid prediction for real audio", async () => {
    if (!up) return;
    const p = await client.predict(wavBuffer(7), "tone.wav");
    expect(p.predictions).toHaveLength(10);
    expect(p.segments).toHaveLength(2);
    expect(p.predictedGenre).toBe(p.predictions[0]!.genre);
  });

  it("passes through its rejection of non-audio", async () => {
    if (!up) return;
    await expect(client.predict(Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt " + "\x00".repeat(40), "latin1"), "bad.wav")).rejects.toMatchObject({
      code: "AUDIO_UNREADABLE",
    } satisfies Partial<AppError>);
  });
});

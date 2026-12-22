# TuneTag API (NestJS)

The only service the browser talks to. It owns accounts, sessions and analysis history in PostgreSQL, and calls the ML service to classify uploads.

```
React SPA ──/api/v1──▶ NestJS API ──▶ PostgreSQL (Prisma)
                            └──────▶ ML service (FastAPI, internal)
```

## Structure

```
src/
  main.ts, app.setup.ts   bootstrap; app.setup is shared with the e2e tests
  config/                 env parsing with Zod; the app refuses to start on bad config
  prisma/                 PrismaService
  common/                 AppError, exception filter ({ error }), response interceptor ({ data, meta }), Zod pipe
  auth/                   register/login/refresh/logout/me, argon2id, JWT guard, refresh-token rotation
  analyses/               upload, history, stats, delete (all scoped to the current user)
  playlists/              playlists, upload queue, background worker
  storage/                audio waiting for the worker
  ml/                     ML service client (timeout, response validation, error mapping)
  health.controller.ts    GET /api/v1/health: database and ML reachability
prisma/schema.prisma      User, RefreshToken, Playlist, Analysis, Prediction, AnalysisSegment
test/                     Jest + Supertest e2e suites, ML integration test
```

## Endpoints

Interactive docs: `http://localhost:4000/api/docs` (disabled when `NODE_ENV=production`).

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/v1/auth/register` | – | 201 `{ user, accessToken }` + refresh cookie. 409 `EMAIL_TAKEN`. 10/min |
| POST | `/api/v1/auth/login` | – | 200 `{ user, accessToken }` + refresh cookie. 401 with the same message for unknown email and wrong password. 10/min |
| POST | `/api/v1/auth/refresh` | cookie | Rotates the refresh cookie, returns a new access token. 30/min |
| POST | `/api/v1/auth/logout` | cookie | 204; revokes the session |
| GET | `/api/v1/auth/me` | Bearer | `{ user }` |
| POST | `/api/v1/analyses` | Bearer | multipart `file`. 201 full analysis; 400/413/415/422 for bad files; 503 `ML_UNAVAILABLE`. 20/min |
| GET | `/api/v1/analyses` | Bearer | `page`, `pageSize` (≤ 50), `genre`, `status`, `sort` = `createdAt:desc` \| `createdAt:asc` \| `confidence:desc` |
| GET | `/api/v1/analyses/stats` | Bearer | `{ totalAnalyses, topGenre, genreDistribution, recent }` (counts completed analyses) |
| GET | `/api/v1/analyses/:id` | Bearer | 404 for missing, malformed **and other users'** ids |
| DELETE | `/api/v1/analyses/:id` | Bearer | 204; same 404 rule; scores and slices cascade |
| PATCH | `/api/v1/analyses/:id` | Bearer | `{ correctedGenre }`: the user's own choice, or `null` to undo it. The model's answer is kept |
| POST | `/api/v1/playlists` | Bearer | `{ name }` → 201 |
| GET | `/api/v1/playlists` | Bearer | `page`, `pageSize`; each with track counts by state |
| GET | `/api/v1/playlists/:id` | Bearer | the playlist and its tracks; poll it for progress |
| POST | `/api/v1/playlists/:id/tracks` | Bearer | multipart `file`, optional `path`. 202 once queued; 409 `PLAYLIST_FULL` or `QUEUE_FULL`. 120/min |
| DELETE | `/api/v1/playlists/:id` | Bearer | 204; removes its tracks and any waiting audio |
| GET | `/api/v1/health` | – | `{ status, database, mlService }`; 503 only if the database is down |

Every response is `{ data, meta? }` or `{ error: { code, message, details? } }`. Unexpected errors are logged and returned as `INTERNAL_ERROR` with no internals.

## Playlists and the worker

The queue is the `Analysis` table: a track is `QUEUED` until a worker claims it with `FOR UPDATE SKIP LOCKED`, so no extra broker is needed and two workers never take the same track. The worker runs inside the API process (`WORKER_ENABLED`, `WORKER_CONCURRENCY`).

- Only 30 seconds from the middle of each track are classified (`PLAYLIST_EXCERPT_SEC`), the length the model was trained on. 50 thirty-second clips took about 25 s on the development machine.
- If the ML service is down, a track is retried after 5, 15, 45 and 135 s and then fails. A damaged file fails at once. Neither stops the others.
- A claim expires, so tracks held by a crashed process are picked up again.
- Audio waits in `UPLOAD_DIR` under a random ID, never the user's filename, and is deleted when the track completes, fails or is deleted. Leftovers are swept at startup.
- Tracks scoring under `UNSURE_BELOW` are marked `unsure` until the user picks a genre. The default belongs to the current model; re-measure it (see `ml-service/README.md`) when the model changes.

## Security decisions

- **Passwords:** argon2id (19 MiB, t=2). Login runs a dummy verify for unknown emails so timing doesn't reveal which emails exist.
- **Sessions:** 15-minute HS256 access token, held in memory by the SPA. Refresh token: 32 random bytes in an `HttpOnly; SameSite=Strict` cookie scoped to `/api/v1/auth`; only its SHA-256 is stored. Each refresh rotates it. Re-presenting a revoked token revokes the whole session family; within 20 s of rotation it is treated as a race between tabs and only that request fails.
- **Ownership:** every analysis query includes `userId`; other users' records are indistinguishable from missing ones.
- **Uploads:** single analyses are held in memory and never written to disk. Playlist tracks are stored only while they wait (see above). Size is capped while streaming (multer), the format is read from magic bytes, and the ML service then validates decoding and duration. Filenames are display-only (UTF-8 repaired, directories and control characters removed).
- **Analysis lifecycle:** a row is created as `PROCESSING`; the scores, slices and `COMPLETED` status are written in one transaction, or the row becomes `FAILED` with an `errorCode`.
- Helmet headers, global rate limiting (120/min, tighter on auth and upload), `x-powered-by` off, Zod validation on every body and query.

## Docker

`Dockerfile` builds a slim runtime image (production dependencies, compiled `dist/`, non-root user, health check). Its `build` stage also holds the Prisma CLI, which `docker-compose.yml` at the repository root uses to run `prisma migrate deploy` before the API starts.

## Run locally

Needs PostgreSQL with a `tunetag` role owning `tunetag` and `tunetag_test` databases, and the ML service running.

```bash
cp .env.example .env          # fill in the DB password; generate JWT_ACCESS_SECRET as described there
npm install
npx prisma migrate dev        # creates the tables
npm run build && npm start    # or: npm run dev
```

On the development machine port 8000 is used by another program, so `.env` points `ML_SERVICE_URL` at `http://127.0.0.1:8100` and the ML service is started with `--port 8100`.

## Tests

```bash
npm test
```

- 55 tests: config, filename and format helpers, auth, analyses and playlists e2e, 2 ML integration.
- The e2e suites use the real app and the **test database** (`DATABASE_URL_TEST`), migrated in global setup. They refuse to run if it's missing or equal to `DATABASE_URL`, and they truncate it.
- The ML client is mocked in the e2e suites. `test/ml.integration.spec.ts` calls the real ML service and skips with a warning if it's unreachable.

## Not yet production-ready

- `COOKIE_SECURE` defaults to `true` in production and needs HTTPS (browsers allow it on `http://localhost`). `CORS_ORIGIN` is only needed if the SPA is served from another origin.
- Behind reverse proxies, set `TRUST_PROXY` to their number (the Docker setup uses 1) so rate limits see the client's address. Setting it higher than the real number lets clients forge their address.
- Rate-limit counters are in memory (per instance); several instances need a shared store such as Redis.
- Expired and revoked refresh tokens are not yet cleaned up by a scheduled job.
- Waiting playlist audio is on local disk, so several API instances need shared storage for `UPLOAD_DIR`.
- Single-file analysis is synchronous, so a long file holds the request open (≈ 9 s for 10 minutes of audio).

# Implementation plan — TuneTag

Order agreed with the project owner: **frontend first**, backend and ML service after. The frontend ships with a clearly labelled in-browser mock adapter so it can be developed and reviewed before the API exists; switching to the real API is a single environment variable.

## Architecture

```
Browser (React SPA) ──HTTPS──▶ Node/NestJS API ──▶ PostgreSQL
                                     │
                                     └──HTTP (internal)──▶ FastAPI ML service
```

The frontend never talks to the ML service or the database.

## Milestones

| # | Milestone | Depends on | Deliverables | Status |
|---|---|---|---|---|
| 1 | Audit & ML feasibility | — | `PROJECT_AUDIT.md`, this file | Done |
| 2 | Frontend | 1 (API contract below) | `frontend/` — Vite + React + TS + Tailwind, all pages, mock adapter, HTTP adapter | Done (this pass) |
| 3 | ML service | 1 | `ml-service/` — feature extraction validated against GTZAN CSV, trained pipeline, `/health`, `/model/info`, `/predict`, pytest | Done (Docker image not yet built) |
| 4 | Backend foundation & DB | — | `backend/` — NestJS + TS, Prisma schema + migrations, error envelope, config | Done |
| 5 | Auth & security | 4 | register/login/refresh/logout/me, bcrypt/argon2, rate limiting, ownership checks | Done |
| 6 | Analysis integration | 3, 5 | upload handling (magic-byte check, size/duration limits, safe filenames), ML client, transactions | Done |
| 7 | History & stats APIs | 6 | pagination, filtering, sorting, stats aggregate, Swagger | Done |
| 8 | Testing | 3–7 | Jest + Supertest (separate test DB), pytest, contract test against frontend types | Done, except the contract test |
| 8a | Playlists | 6, 7 | batch upload, database-backed queue and worker, grouping by genre, "not sure", manual correction, `.m3u8` export | Done |
| 8b | Better model | 3 | SVM replaces the Random Forest after a track-grouped comparison (`ml-service/README.md`) | Done |
| 9 | Docker & CI | 8 | 3 Dockerfiles, compose with Postgres volume + health checks, GitHub Actions | Docker done and tested; CI not started |
| 10 | Docs | all | README: setup, env vars, API, ML limitations | — |

## API contract (the frontend is built against this)

Source of truth for types: `frontend/src/api/types.ts`. Every response is either
`{ "data": ... , "meta"?: ... }` or `{ "error": { "code": string, "message": string, "details"?: object } }`.

### Auth

Access token is a short-lived JWT returned in the body and kept in memory by the client. Refresh token is an `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth`.

| Method | Path | Body | 2xx `data` |
|---|---|---|---|
| POST | `/api/v1/auth/register` | `{ email, password }` | `{ user, accessToken }` (201) |
| POST | `/api/v1/auth/login` | `{ email, password }` | `{ user, accessToken }` |
| POST | `/api/v1/auth/refresh` | — (cookie) | `{ user, accessToken }` |
| POST | `/api/v1/auth/logout` | — | `null` (204 also accepted) |
| GET | `/api/v1/auth/me` | — | `{ user }` |

`/auth/refresh` is an addition to the original endpoint list; it is what makes the refresh-token strategy work.

### Analyses

| Method | Path | Notes |
|---|---|---|
| POST | `/api/v1/analyses` | `multipart/form-data`, field `file`. Returns full `Analysis` (201). Synchronous: the request returns after inference. |
| GET | `/api/v1/analyses` | `page` (1-based), `pageSize` (≤ 50), `genre`, `status`, `sort` = `createdAt:desc` \| `createdAt:asc` \| `confidence:desc`. `meta: { page, pageSize, total, totalPages }`. |
| GET | `/api/v1/analyses/stats` | `{ totalAnalyses, topGenre, genreDistribution, recent }` |
| GET | `/api/v1/analyses/:id` | 404 (not 403) when the analysis belongs to someone else. |
| DELETE | `/api/v1/analyses/:id` | 204. Same 404 rule. |

`Analysis` = `{ id, originalFilename, fileSize, durationSec, predictedGenre, topConfidence, modelVersion, status, errorCode, createdAt, predictions: [{ genre, confidence }], segments: [{ index, startSec, endSec, genre, confidence }] }`. `durationSec`, `predictedGenre`, `topConfidence` and `modelVersion` are null for failed analyses; `errorCode` explains the failure. `GET /analyses` also accepts `status`.

`segments` is justified by the model itself: it classifies 3 s windows, so the per-window winners are real output, not decoration. This adds one table (`AnalysisSegment`) to the schema in the brief.

### Playlists

| Method | Path | Notes |
|---|---|---|
| PATCH | `/api/v1/analyses/:id` | `{ correctedGenre: genre \| null }` |
| POST | `/api/v1/playlists` | `{ name }` → summary (201) |
| GET | `/api/v1/playlists` | `page`, `pageSize` |
| GET | `/api/v1/playlists/:id` | summary + `tracks` |
| POST | `/api/v1/playlists/:id/tracks` | multipart `file`, optional `path`; 202, classified in the background |
| DELETE | `/api/v1/playlists/:id` | 204 |

Summary = `{ id, name, createdAt, counts: { total, queued, processing, completed, failed, unsure } }`. Track = analysis summary + `sourcePath`, `unsure`. Analyses also carry `correctedGenre`, `playlistId` and the status `queued`.

### Error codes the frontend handles specifically

`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `EMAIL_TAKEN` (409), `FILE_TOO_LARGE` (413), `UNSUPPORTED_MEDIA` (415), `AUDIO_UNREADABLE` (422), `AUDIO_TOO_SHORT` / `AUDIO_TOO_LONG` (422), `RATE_LIMITED` (429), `ML_UNAVAILABLE` (503).

## Backend framework

NestJS replaces Express (project owner's decision, 2026-12-18). NestJS runs on Express underneath, so Supertest, Multer and the planned middleware still apply; its modules, guards, pipes and exception filters give the structure the brief asks for (no business logic in route handlers).

## Frontend decisions

- **Stack:** React 19, TypeScript strict, Vite, Tailwind v4, React Router, TanStack Query, React Hook Form + Zod. No chart library — the three charts are small hand-written SVG/HTML.
- **Adapters:** `VITE_API_MODE=mock|http`. Mock mode stores data in `localStorage`, reads real file size and real duration (Web Audio decode), and produces **simulated** predictions derived from a hash of the file. A permanent banner says predictions are simulated. Mock mode is a development tool, not a feature.
- **Results vs. details:** the "prediction results" and "analysis details" pages are one route (`/analyses/:id`). After upload the user lands there with a "just analyzed" state. Two routes would duplicate the same rendering logic.
- **Charts:** one accent color for the winning genre, neutral for the rest, every genre labelled. Ten categorical colors cannot be made colorblind-safe.

## Known risks

| Risk | Impact | Mitigation |
|---|---|---|
| `harmony` / `perceptr` extraction cannot be matched to the CSV | Model trained on CSV won't transfer to uploaded audio | Validate per-feature against GTZAN rows; if unmatched, retrain on features extracted by our own pipeline from GTZAN WAVs (consistent train/serve path) and document it. |
| True track-level accuracy is much lower than 87 % | Users over-trust results | Publish only grouped-CV accuracy; UI states confidences are uncalibrated and genres are limited to 10. |
| GTZAN is small and has known label/duplicate issues | Poor generalisation to modern music | Document in README; out of scope to fix. |
| Long uploads make synchronous inference slow | Request timeouts | Duration cap (default 10 min), analyse at most N windows; playlists are classified by a background worker. |
| MP3 decoding needs ffmpeg in the ML image | Upload failures | Install ffmpeg in the ML Dockerfile; test each format in pytest. |

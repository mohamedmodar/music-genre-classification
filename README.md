# TuneTag

TuneTag tags music by genre. Upload one track to see how a model hears it, slice by slice, or upload a batch of up to 50 songs and get them sorted into genre playlists you can download.

It started as a Kaggle notebook on the GTZAN dataset and is now a full-stack app: a React frontend, a NestJS API with PostgreSQL, and a Python service that runs the model.

> **Status:** works end to end on a development machine and ships with a Docker setup. See [What isn't done yet](#what-isnt-done-yet) before putting it on a public server.

## What it does

- **Analyze a track.** Upload WAV, MP3, FLAC or OGG (up to 20 MB and 10 minutes). The track is cut into 3-second slices, each slice is classified, and the results are averaged into one tag. The result page shows the genre each slice sounded like and a score for every genre.
- **Sort a playlist.** Pick up to 50 songs or a whole folder. Songs are classified in the background while a progress bar fills and each song lands under its genre.
  - Songs the model isn't confident about go under **Not sure** for you to decide.
  - You can move any song to another genre. The model's own answer is kept next to yours.
  - Download one `.m3u8` playlist file per genre. Save it in your music folder and open it in a player such as VLC.
- **History and dashboard.** Filter and page through past analyses, see which genres show up most, and delete what you don't need.
- **Accounts.** Register and sign in. Nobody can read or delete another user's analyses.

The model knows ten genres: blues, classical, country, disco, hip-hop, jazz, metal, pop, reggae and rock. Every song gets one of them, even if it belongs to none.

## How well the model works

All numbers come from 5-fold cross-validation **grouped by track**: the slices of one song are never split between training and testing, so the model is always scored on songs it hasn't heard.

| Model | Track accuracy |
|---|---|
| **SVM on quantile-normalised features (used)** | **84.1 %** (83.6 % on extra splits not used to choose it) |
| Random Forest from the original notebook, same evaluation | 77.2 % |
| The notebook's own figure for that Random Forest | about 87 %, inflated by leakage (see below) |

- **Not sure:** songs scoring under 0.55 go to the Not sure group. That is about 22 % of test songs and catches 61 % of the mistakes. The songs above the cut-off were right 92 % of the time.
- **Genre by genre:** classical 100 %, jazz 91 %, country 90 %, metal 89 %, pop 88 %, blues 87 %, disco 79 %, hip-hop 77 %, reggae 71 %, rock 69 %.

Expect less on real music. GTZAN is 1,000 clips from around 2000, with known label errors and repeated artists. The scores are not calibrated probabilities: a score of 0.64 doesn't mean "64 % likely".

How the model was chosen, and the checks behind these numbers, are in [`ml-service/README.md`](ml-service/README.md).

## How it works

```
Browser (React)  ──/api/v1──▶  NestJS API  ──▶  PostgreSQL
                                   │
                                   └──HTTP (internal)──▶  FastAPI ML service  ──▶  scikit-learn model
```

The browser only talks to the API. The API owns accounts, history and playlists, and is the only caller of the ML service.

1. **Check.** The file format is read from the file's first bytes, not its name. Size and duration are checked in the browser for quick feedback, then again on the server.
2. **Extract.** The ML service decodes the audio to 22 050 Hz mono and cuts it into 3-second slices. It computes 58 numbers per slice with librosa, such as MFCCs, spectral centroid, chroma and tempo, in the same order as the training data.
3. **Classify.** The SVM scores every slice. The track's scores are the average over its slices, and the highest one is the tag.
4. **Playlists.** Uploaded songs wait in a queue, which is a table in PostgreSQL, and a background worker classifies 30 seconds from the middle of each.
   - If the ML service is down, songs are retried for a few minutes.
   - A damaged file fails on its own without stopping the others.
   - The audio is deleted as soon as each song is done.

## Tech stack

| Part | Stack |
|---|---|
| Frontend | React 19, TypeScript (strict), Vite, Tailwind CSS 4, React Router, TanStack Query, React Hook Form, Zod |
| API | NestJS 11 on Node.js, TypeScript, Prisma 6, PostgreSQL, Zod, Swagger, argon2 |
| ML service | Python 3.13, FastAPI, scikit-learn, librosa, NumPy |
| Tests | Jest and Supertest (API), Vitest (frontend), pytest (ML) |

## Repository layout

```
frontend/                        React app; can run on its own with simulated predictions
backend/                         NestJS API, Prisma schema and migrations, e2e tests
ml-service/                      FastAPI service, trained model, training and evaluation scripts
  models/genre_svm.joblib        the trained model (3.4 MB), so the service runs without the dataset
  reports/                       measured results: accuracy, model comparison, not-sure cut-off
docker-compose.yml               the whole app in containers
.env.example                     settings for docker compose
data/                            dataset location (not committed, see data/README.md)
music-genre-classification.ipynb the original notebook
PROJECT_AUDIT.md                 what was wrong with the original notebook and how it was fixed
IMPLEMENTATION_PLAN.md           milestones, API contract, risks
```

## Run it with Docker

Needs Docker with Compose v2. This starts the database, the ML service, the API and a web server, with migrations applied automatically.

```bash
cp .env.example .env          # fill in POSTGRES_PASSWORD and JWT_ACCESS_SECRET (commands to generate them are inside)
docker compose up --build     # then open http://localhost:8080
```

- **One entry point.** Only the web container is published. It serves the app and forwards `/api` to the API, so the browser sees a single origin and no CORS is needed. The API, ML service and database are on the internal network only.
- **Data.** The database lives in the `db-data` volume and survives restarts. Playlist audio waiting to be classified is in `uploads`. `docker compose down -v` deletes both.
- **Production settings.** The API runs with `NODE_ENV=production`: Swagger is off, cookies are `Secure`, and it trusts exactly one proxy (the web container) for client addresses. The web server adds a Content Security Policy and other security headers.
- **Health checks.** Every service has one, and each waits for what it depends on.

## Run it locally without Docker

You need Node.js 20.19 or newer, Python 3.13 and PostgreSQL. Each part has more detail in its own README.

### Try the frontend alone

No backend, database or Python needed. Predictions are **simulated** and a banner says so.

```bash
cd frontend
cp .env.example .env          # VITE_API_MODE=mock
npm install
npm run dev                   # http://localhost:5173
```

### Run the whole app

1. **Database.** Create a `tunetag` role that owns two databases, `tunetag` and `tunetag_test`.

2. **ML service.**

   ```bash
   cd ml-service
   python -m venv .venv
   .venv/Scripts/python -m pip install -r requirements-dev.txt    # on macOS/Linux: .venv/bin/python
   .venv/Scripts/python -m uvicorn app.main:app --port 8000
   ```

3. **API.**

   ```bash
   cd backend
   cp .env.example .env          # set the database password and JWT_ACCESS_SECRET (instructions inside)
   npm install
   npx prisma migrate dev
   npm run build && npm start    # http://localhost:4000, API docs at /api/docs
   ```

4. **Frontend.** Set `VITE_API_MODE=http` in `frontend/.env`, then run `npm run dev`. The dev server forwards `/api` to the API.

If port 8000 is taken, start the ML service on another port and change `ML_SERVICE_URL` in `backend/.env` to match.

## Tests

| Part | Command | Tests |
|---|---|---|
| API | `cd backend && npm test` | 55: auth, analyses, playlists and the queue, file checks, config, and a real call to the ML service |
| ML service | `cd ml-service && .venv/Scripts/python -m pytest` | 38: audio decoding, feature extraction against the dataset, model loading, the HTTP API |
| Frontend | `cd frontend && npm test` | 15: upload checks, playlist grouping, playlist files, upload queue |

The API tests use the separate test database and refuse to run against the main one. Tests that need the dataset or a running ML service skip and say so.

## API

All routes are under `/api/v1`. When the API runs in development, interactive docs are at `http://localhost:4000/api/docs`.

| Area | Routes |
|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` |
| Analyses | `POST /analyses`, `GET /analyses` (paging, genre and status filters, sorting), `GET /analyses/stats`, `GET`, `PATCH` and `DELETE /analyses/:id` |
| Playlists | `POST /playlists`, `GET /playlists`, `GET` and `DELETE /playlists/:id`, `POST /playlists/:id/tracks` |
| Health | `GET /health` |

Every response is `{ data, meta? }` or `{ error: { code, message } }`. Details are in [`backend/README.md`](backend/README.md).

## Security

- **Passwords:** hashed with argon2id.
- **Sessions:** a short-lived access token kept in memory, and a refresh token in an HttpOnly cookie that changes on every use.
- **Privacy:** every query is scoped to the signed-in user, and another user's analysis looks the same as one that doesn't exist.
- **Uploads:** checked by content, capped in size and duration, and never stored under the user's filename. Waiting playlist audio is deleted once it is classified.
- **Limits and errors:** requests are rate limited, and error responses never include internal details.

## From notebook to app

The original notebook trained a neural network, KNN and a Random Forest on GTZAN's precomputed features and reported up to 88 % accuracy. The audit in [`PROJECT_AUDIT.md`](PROJECT_AUDIT.md) found why that figure was too high:

- **Shared songs.** Each 30-second song is split into ten 3-second rows, and the rows were shuffled before splitting. Slices of the same song ended up in both training and test data, so the model was partly tested on songs it had already seen.
- **Scaling leaks.** The scaler was fitted on all the data, or separately on the test set.
- **Not deployable.** The notebook saved no model and could only classify rows of the CSV, not audio files.

TuneTag fixes these:

- **Features from audio.** Feature extraction was rebuilt with librosa and checked against the dataset's own numbers. On ten held-out songs it gave the same genre as the dataset's features for 10 of 10.
- **Honest evaluation.** Training splits by song, and scaling is fitted on training data only.
- **Measured choice.** Models were compared on the same splits, and the SVM was confirmed on splits that weren't used to choose it.

## What isn't done yet

- **HTTPS.** The web container speaks plain HTTP. On a public server, put it behind something that terminates HTTPS (a load balancer, Caddy, or Nginx with certificates). If that adds a second proxy, raise `TRUST_PROXY` to match.
- **CI.** There is no GitHub Actions pipeline yet.
- **Backups and monitoring.** Nothing backs up the database volume or alerts when a service is down.
- **Rate limits** are counted in memory, which is fine for one API container but not several.
- **Scaling.** Waiting playlist audio sits on local disk, so running several API instances would need shared storage.
- **More genres.** Genres beyond GTZAN's ten, such as electronic, Latin or Arabic, need labelled audio or a pretrained model. GTZAN has none of them.

## Data and licences

The GTZAN dataset isn't included. It comes from [Kaggle](https://www.kaggle.com/datasets/andradaolteanu/gtzan-dataset-music-genre-classification); see [`data/README.md`](data/README.md) for which files are needed. GTZAN is meant for research, and the trained model inherits that.

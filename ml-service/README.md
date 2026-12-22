# TuneTag ML service

FastAPI service that tags an audio file with one of the ten GTZAN genres. Internal only: the Node API calls it; browsers never do.

## How a prediction is made

1. **Validate.** The format is read from the file's first bytes (WAV, FLAC, OGG, MP3), not from its name. Size, duration (3 s to 10 min by default) and decodability are checked; duration is checked before the full decode.
2. **Decode.** Down-mix to mono and resample to 22 050 Hz (the rate of the training data).
3. **Slice.** Cut into consecutive slices of exactly 66 149 samples (≈ 3 s), matching `features_3_sec.csv`. A trailing partial slice is dropped.
4. **Extract.** 58 features per slice with librosa, in the CSV's column order (`app/features.py`).
5. **Classify.** The saved pipeline (quantile normalisation fitted on training data, then an RBF support vector machine) scores every slice. The track's scores are the mean over slices; the top one is the tag.

## Endpoints

| Method | Path | Returns |
|---|---|---|
| GET | `/health` | `{ status, modelVersion }` |
| GET | `/model/info` | model version, genres, evaluation results, limits, confidence note |
| POST | `/predict` | multipart field `file`, optional `?excerptSec=` (6–600) to analyse only that many seconds from the middle → `predictedGenre`, `confidence`, `predictions[]` (all 10, sorted), `segments[]` (one per slice), `modelVersion`, `durationSec`, `analyzedSec`, `format`, `processingMs` |

Errors are `{ "error": { "code", "message" } }`: `AUDIO_EMPTY` 400, `VALIDATION_ERROR` 400, `FILE_TOO_LARGE` 413, `UNSUPPORTED_MEDIA` 415, `AUDIO_UNREADABLE` / `AUDIO_TOO_SHORT` / `AUDIO_TOO_LONG` 422, `INFERENCE_FAILED` 500 (details are logged, never returned).

## Model quality (measured, not copied from the notebook)

From `scripts/train.py`, 5-fold cross-validation **grouped by track**, so no song has slices in both training and test data:

| Measure | Result |
|---|---|
| Track accuracy (whole 30 s file, what users see) | **84.1 % ± 1.6** |
| Slice accuracy (single 3 s slice) | 75.2 % ± 2.4 |
| Notebook's Random Forest, same folds, track accuracy | 77.2 % |
| Notebook's Random Forest and its own method (slices shuffled, track leakage) | 86.6 % slice accuracy, inflated |

Track recall by genre: classical 100 %, jazz 91 %, country 90 %, metal 89 %, pop 88 %, blues 87 %, disco 79 %, hip-hop 77 %, reggae 71 %, rock 69 %. Rock is most often confused with disco and pop. The full confusion matrix is in `reports/training_metrics.json`.

### Why this model

`scripts/compare_models.py` compares classifiers on three sets of folds used for choosing and three more that were only looked at afterwards (`reports/model_comparison.json`). On those last three the SVM reached 83.6 % and the Random Forest 77.5 %. Averaging the SVM with gradient boosting gave 83.3 %, no gain for a second model, so the simpler one is used. Adding whole-track averages as extra features lowered accuracy and was dropped.

### The "not sure" cut-off

`scripts/confidence_threshold.py` measures accuracy at each score level (`reports/confidence_threshold.json`). The backend files playlist tracks scoring below **0.55** under "not sure": 22 % of held-out tracks, catching 61 % of the mistakes. Tracks above it were right 92 % of the time. The cut-off was read off the same folds, so expect somewhat less on real music.

### Why ten genres

Merging the pairs that are confused most (hip-hop with reggae, disco with pop, rock with country) gains only 1–2 points and makes the tag less useful, so GTZAN's ten genres stay. Adding genres such as electronic, Latin or Arabic needs labelled audio of them; GTZAN has none.

## Train/serve consistency

The script that produced the Kaggle CSV isn't published, so `app/features.py` reproduces it with librosa 0.11 defaults (`harmony`/`perceptr` = mean/variance of `librosa.effects.hpss` output). `scripts/validate_features.py` compares it with the CSV on the 10 sample tracks (100 slices):

- Median difference: 0.005 standard deviations per feature; 90 % of differences are under 0.03. The largest gaps are `chroma_stft_var`, `harmony_mean` and `perceptr_mean`. `tempo` matches exactly except one slice where beat tracking picked a different tempo.
- Effect on decisions, using a model trained **without** those 10 tracks: 95 % of slices and 10 of 10 tracks got the same genre from our features as from the CSV's; mean score change 0.005. Agreement is not accuracy: a model that never saw these 10 tracks tags 5 of them correctly. They are in the final model's training data, so don't use them to demonstrate accuracy.

This is evidence from 10 tracks, not proof. Exact equality isn't achievable across librosa versions.

## Limitations

- Only the ten GTZAN genres exist; every file gets one of them.
- Confidence is the classifier's score averaged over slices. It is **not calibrated** and must not be presented as a probability.
- GTZAN is 1,000 clips from around 2000, with known label noise and repeated artists. Real-world accuracy on modern music is likely below the figures above.
- Uploads that aren't 22 050 Hz are resampled; the training audio was not, which may shift some features slightly.
- Speed: about 45 ms per slice with 4 threads (about 9 s for a 10-minute file) on the development machine. Inference is synchronous.

## Run locally

```bash
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest                  # 38 tests; data-dependent ones skip if data/gtzan is absent
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Retrain (needs `../data/gtzan`, see `../data/README.md`):

```bash
.venv\Scripts\python scripts\validate_features.py   # writes reports/, feeds the skew check
.venv\Scripts\python scripts\compare_models.py      # optional, slow: writes reports/model_comparison.json
.venv\Scripts\python scripts\confidence_threshold.py # writes reports/confidence_threshold.json
.venv\Scripts\python scripts\train.py               # writes models/genre_svm.joblib and reports/training_metrics.json
```

`models/genre_svm.joblib` (3.4 MB) is committed so the service runs without the dataset. It's a pickle: only load artifacts produced by `train.py`. Keep `scikit-learn` and `numpy` at the versions in `requirements.txt` (also recorded inside the bundle).

## Configuration

See `.env.example`: `MODEL_PATH`, `MAX_UPLOAD_MB`, `MAX_DURATION_SEC`, `MIN_DURATION_SEC`, `EXTRACTION_WORKERS`.

## Docker

```bash
docker build -t tunetag-ml .
docker run -p 8000:8000 tunetag-ml
```

In the full app it runs from `docker-compose.yml` at the repository root, on the internal network only.

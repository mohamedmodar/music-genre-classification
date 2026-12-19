# Project audit — music-genre-classification

Audit date: 2026-12-18. Scope: everything committed to this repository at commit `91428c6`.

## 1. What the repository contains

| Path | What it is |
|---|---|
| `README.md` | Narrative write-up of the notebook, with screenshots hosted on GitHub. |
| `music-genre-classification.ipynb` | A single Kaggle notebook (run on Kaggle's `/opt/conda` Python 3.10 image). |

That is the whole repository. There are **no**:

- saved models (no `.pkl`, `.joblib`, `.h5`, `.keras`),
- fitted scaler or label encoder artifacts,
- datasets (the notebook reads Kaggle's `gtzan-dataset-music-genre-classification` from `../input/...`),
- feature-extraction scripts (the CSV features were precomputed by the dataset author),
- dependency files (`requirements.txt`, `environment.yml`, `pyproject.toml`),
- tests, source modules, or CI configuration.

## 2. Data and features

- Dataset: GTZAN — 10 genres × 100 tracks × 30 s, 22 050 Hz mono WAV. Source: https://www.kaggle.com/datasets/andradaolteanu/gtzan-dataset-music-genre-classification (contains `genres_original/`, `images_original/`, `features_30_sec.csv`, `features_3_sec.csv`). Kaggle requires a signed-in download; the data is not committed and must not be. Local copy: `data/gtzan/` holds both CSVs plus one WAV per genre in `samples/` (see `data/README.md`). Checked 2026-12-18: 9,990 slice rows across 1,000 tracks (10 tracks have 9 slices), no malformed rows, `length` is a constant 66 149, and the 10 WAVs match the CSV sample counts exactly.
- Genres (order from `os.listdir`, which is filesystem-dependent and therefore **not reproducible**):
  `disco, metal, reggae, blues, rock, classical, jazz, hiphop, country, pop`.
- Training table: `features_3_sec.csv` — each 30 s track split into ten 3 s segments (≈ 9 990 rows).
- Feature vector: 58 numeric columns, in CSV order:
  `length`, `chroma_stft_mean/var`, `rms_mean/var`, `spectral_centroid_mean/var`,
  `spectral_bandwidth_mean/var`, `rolloff_mean/var`, `zero_crossing_rate_mean/var`,
  `harmony_mean/var`, `perceptr_mean/var`, `tempo`, `mfcc1..mfcc20_mean/var`.
  (Confirmed by the baseline network's first layer: 7 080 params = (58 + 1) × 120.)
- `filename` is dropped; `label` is the target.

## 3. Models in the notebook

| Model | How it was evaluated | Reported result (copied verbatim from notebook outputs) |
|---|---|---|
| Keras dense NN (120-64-10, softmax, `binary_crossentropy`) | 70/30 split, 20 epochs | 62.3 % accuracy (README says 64 %) |
| KNN (`n_neighbors=10`) | 5-fold CV, shuffled | 86.0–88.3 % per fold |
| Random Forest (100 trees) | 80/20 split; then 5-fold CV | 87.5 % split; 86.2–87.5 % per fold |
| Gaussian NB, SVC | 80/20 split | Cell has no saved output — no result recorded |

## 4. Correctness problems found

These matter for anyone treating the numbers above as real-world accuracy.

1. **Scaler leakage / mismatch (NN).** `X_test = scaler.fit_transform(X_test)` fits a *second* scaler on the test set. Train and test are scaled differently; the reported 62 % is not a valid holdout estimate.
2. **Scaler fit on the full dataset before CV (KNN, RF).** `X = scaler.fit_transform(X)` runs before `KFold`, so each fold's test data influences scaling.
3. **Segment leakage.** Rows are 3 s segments; `train_test_split` / `KFold` shuffle segments, so segments from the *same 30 s track* land in both train and test. This is a well-known GTZAN pitfall and inflates accuracy substantially. The ~87 % figures should be read as segment-level, track-leaked accuracy, not accuracy on unseen songs.
4. **Double scaling in the demo cell.** The interactive cell takes a row from the already-scaled `X` and calls `scaler.transform` again (visible in its output: the `length` feature becomes `-66149`). Its predictions are not meaningful.
5. **Label order is non-deterministic.** The NN maps labels through `genres = os.listdir(...)`; a different filesystem order silently permutes classes.
6. **`length` is a feature.** It is constant (66 149 samples) for 3 s segments, so it carries no information but must be supplied at inference time with exactly that value.
7. **Library drift.** Notebook output shows a NumPy/SciPy version warning; no versions are pinned anywhere.

## 5. Can the existing work serve predictions from uploaded audio?

**No, not as it stands.** There is no trained artifact to load, and the code that produced `features_3_sec.csv` is not in the repository. To serve predictions, the ML service will need to:

1. Implement feature extraction with librosa that reproduces the CSV columns. Most columns map directly to librosa (`chroma_stft`, `rms`, `spectral_centroid`, `spectral_bandwidth`, `spectral_rolloff`, `zero_crossing_rate`, `mfcc(n_mfcc=20)`, `beat.tempo`). `harmony` and `perceptr` are not documented by the dataset; the usual interpretation is `librosa.effects.hpss` (harmonic / percussive components). **This must be validated** by extracting features from GTZAN WAVs and comparing against the published CSV rows before trusting it.
2. Retrain the chosen scikit-learn model **once**, with the leakage fixes above (track-grouped splits via `GroupKFold`, scaler fit on train only inside a `Pipeline`), and persist the pipeline + label list + feature order + library versions with `joblib`.
3. At inference: load audio at 22 050 Hz mono, cut into 3 s windows, extract the 58 features per window, apply the **saved** scaler, predict per window, and aggregate (mean of `predict_proba`).

Retraining is necessary because no model was saved, not because the approach is being replaced. Random Forest is the recommended model to carry forward: it matched KNN in the notebook and its `predict_proba` is better behaved than KNN's (which only produces multiples of 1/k).

## 6. What carries over

| Component | Decision |
|---|---|
| GTZAN dataset + 3 s segment approach | Reuse. |
| 58-feature definition and order | Reuse exactly. |
| Random Forest (100 trees) | Reuse the configuration; retrain with the leakage fixes. |
| KNN, NN | Keep in the notebook as research history; not served. |
| MinMaxScaler | Reuse the method; fit on training folds only, persist it. |
| Notebook demo cell | Do not reuse (double scaling). |

## 7. Honesty constraints for the product

- The platform must state that it only knows the 10 GTZAN genres; anything else (EDM, K-pop, ambient…) will be forced into one of them.
- Confidence values are averaged Random Forest vote fractions. They are **not calibrated probabilities** and the UI must say so.
- Accuracy published in the product must come from the retrained, track-grouped evaluation — not the notebook's leaked numbers.

## 8. Resolution (ML service milestone, 2026-12-18)

- Feature extraction reimplemented in `ml-service/app/features.py`; on 100 GTZAN slices it is within a median 0.005 standard deviations of the CSV, and a held-out model made the same track-level decision on 10/10 tracks from either source.
- Random Forest retrained with track-grouped CV and an in-pipeline scaler. Honest accuracy: **77.2 % per track, 70.8 % per slice**. The notebook's method on the same data gives 86.6 %, confirming the leakage in section 4.
- Details: `ml-service/README.md`, `ml-service/reports/`.

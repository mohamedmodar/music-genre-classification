"""Train the genre classifier, measure it honestly against the notebook's Random Forest, and save it.

What changed from the notebook (see PROJECT_AUDIT.md):
- Splits are grouped by track, so slices of one song are never in both train and test.
- Feature scaling lives inside a Pipeline, so it is fitted on training folds only.
- Label order is sorted, not taken from os.listdir.
- The classifier is an RBF support vector machine on quantile-normalised features. It beat the
  notebook's RandomForestClassifier(n_estimators=100) on the same folds; compare_models.py has the
  comparison. The forest is still measured here as the baseline.

Run: python scripts/train.py   (needs data/gtzan/features_3_sec.csv; run validate_features.py first
for the train/serve skew check)
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
import librosa
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_selection import VarianceThreshold
from sklearn.metrics import accuracy_score, confusion_matrix
from sklearn.model_selection import KFold, StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler, QuantileTransformer
from sklearn.svm import SVC

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.features import FEATURE_NAMES, SAMPLE_RATE, SLICE_SAMPLES  # noqa: E402

DATA = ROOT.parent / "data" / "gtzan"
REPORTS = ROOT / "reports"
MODEL_PATH = ROOT / "models" / "genre_svm.joblib"
SEED = 42
FOLDS = 5


def make_pipeline() -> Pipeline:
    return Pipeline([
        # `length` is the same for every slice; left in, it would distort the SVM's distances.
        ("drop_constant", VarianceThreshold()),
        ("scale", QuantileTransformer(output_distribution="normal", random_state=SEED)),
        ("svm", SVC(C=3, probability=True, random_state=SEED)),
    ])


def make_baseline() -> Pipeline:
    """The notebook's model."""
    return Pipeline([
        ("scale", MinMaxScaler()),
        ("rf", RandomForestClassifier(n_estimators=100, random_state=SEED, n_jobs=-1)),
    ])


def track_level(proba: np.ndarray, groups: np.ndarray, y: np.ndarray, classes: np.ndarray):
    """Average slice probabilities per track, then take the argmax: how the service tags a whole file."""
    frame = pd.DataFrame(proba, columns=classes)
    frame["track"] = groups
    frame["label"] = y
    mean = frame.groupby("track")[list(classes)].mean()
    truth = frame.groupby("track")["label"].first().loc[mean.index]
    return truth.to_numpy(), classes[mean.to_numpy().argmax(axis=1)]


def main() -> None:
    REPORTS.mkdir(exist_ok=True)
    MODEL_PATH.parent.mkdir(exist_ok=True)

    df = pd.read_csv(DATA / "features_3_sec.csv")
    X = df[list(FEATURE_NAMES)].to_numpy(dtype=np.float64)
    y = df["label"].to_numpy()
    groups = df["filename"].str.rsplit(".", n=2).str[0].to_numpy()  # blues.00000.3.wav -> blues.00000
    classes = np.array(sorted(np.unique(y)))

    # 1. Honest estimate: track-grouped, stratified 5-fold CV.
    slice_acc, track_acc, baseline_acc, all_true, all_pred = [], [], [], [], []
    for fold, (tr, te) in enumerate(StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=SEED).split(X, y, groups), 1):
        assert not set(groups[tr]) & set(groups[te]), "track leaked across folds"
        model = make_pipeline().fit(X[tr], y[tr])
        proba = model.predict_proba(X[te])
        assert list(model.classes_) == list(classes)
        slice_acc.append(accuracy_score(y[te], classes[proba.argmax(1)]))
        t_true, t_pred = track_level(proba, groups[te], y[te], classes)
        track_acc.append(accuracy_score(t_true, t_pred))
        rf = make_baseline().fit(X[tr], y[tr])
        baseline_acc.append(accuracy_score(*track_level(rf.predict_proba(X[te]), groups[te], y[te], classes)))
        all_true.extend(t_true)
        all_pred.extend(t_pred)
        print(f"fold {fold}: slice acc {slice_acc[-1]:.3f}  track acc {track_acc[-1]:.3f}  (random forest {baseline_acc[-1]:.3f})")

    # 2. The notebook's method (shuffled slices, leaky) for comparison only.
    leaky = []
    for tr, te in KFold(n_splits=FOLDS, shuffle=True, random_state=SEED).split(X):
        leaky.append(accuracy_score(y[te], make_baseline().fit(X[tr], y[tr]).predict(X[te])))

    cm = confusion_matrix(all_true, all_pred, labels=classes)
    per_genre = {str(g): float(cm[i, i] / cm[i].sum()) for i, g in enumerate(classes)}

    # 3. Train/serve skew: does our librosa extraction change the model's decisions?
    skew = None
    extracted = REPORTS / "extracted_samples.csv"
    if extracted.exists():
        ours = pd.read_csv(extracted)
        sample_tracks = set(ours.filename.str.rsplit(".", n=2).str[0])
        keep = ~np.isin(groups, list(sample_tracks))
        model = make_pipeline().fit(X[keep], y[keep])  # the sample tracks are unseen here
        ref = df.set_index("filename").loc[ours.filename]
        p_csv = model.predict_proba(ref[list(FEATURE_NAMES)].to_numpy())
        p_ours = model.predict_proba(ours[list(FEATURE_NAMES)].to_numpy())
        tracks = ours.filename.str.rsplit(".", n=2).str[0].to_numpy()
        labels = ref["label"].to_numpy()
        _, t_csv = track_level(p_csv, tracks, labels, classes)
        _, t_ours = track_level(p_ours, tracks, labels, classes)
        skew = {
            "slices": int(len(ours)),
            "tracks": int(len(sample_tracks)),
            "slice_prediction_agreement": float(np.mean(p_csv.argmax(1) == p_ours.argmax(1))),
            "track_prediction_agreement": float(np.mean(t_csv == t_ours)),
            "mean_abs_probability_diff": float(np.mean(np.abs(p_csv - p_ours))),
            "max_abs_probability_diff": float(np.max(np.abs(p_csv - p_ours))),
        }
        print("skew check:", json.dumps(skew))

    # 4. Final model on all data.
    t0 = time.perf_counter()
    final = make_pipeline().fit(X, y)
    fit_seconds = time.perf_counter() - t0

    version = "svm-gtzan-" + datetime.now(timezone.utc).strftime("%Y%m%d")
    metrics = {
        "track_grouped_cv": {
            "folds": FOLDS,
            "slice_accuracy_mean": float(np.mean(slice_acc)),
            "slice_accuracy_std": float(np.std(slice_acc)),
            "track_accuracy_mean": float(np.mean(track_acc)),
            "track_accuracy_std": float(np.std(track_acc)),
            "baseline_random_forest_track_accuracy_mean": float(np.mean(baseline_acc)),
            "track_recall_by_genre": per_genre,
            "track_confusion_matrix": {"labels": classes.tolist(), "rows_true_cols_pred": cm.tolist()},
        },
        "notebook_method_leaky_slice_accuracy_mean": float(np.mean(leaky)),
        "train_serve_skew": skew,
    }
    bundle = {
        "pipeline": final,
        "classes": classes.tolist(),
        "feature_names": list(FEATURE_NAMES),
        "sample_rate": SAMPLE_RATE,
        "slice_samples": SLICE_SAMPLES,
        "model_version": version,
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "training_rows": int(len(df)),
        "metrics": metrics,
        "library_versions": {"scikit-learn": sklearn.__version__, "numpy": np.__version__, "librosa": librosa.__version__},
    }
    joblib.dump(bundle, MODEL_PATH, compress=3)
    (REPORTS / "training_metrics.json").write_text(json.dumps({k: v for k, v in bundle.items() if k != "pipeline"}, indent=2))
    size_mb = MODEL_PATH.stat().st_size / 1e6
    print(f"\ntrack-grouped CV: slice acc {np.mean(slice_acc):.3f} ± {np.std(slice_acc):.3f}, "
          f"track acc {np.mean(track_acc):.3f} ± {np.std(track_acc):.3f}")
    print(f"notebook method (leaky): slice acc {np.mean(leaky):.3f}")
    print("track recall by genre:", {g: round(v, 2) for g, v in per_genre.items()})
    print(f"saved {MODEL_PATH.name} ({size_mb:.1f} MB, fit {fit_seconds:.1f}s, version {version})")


if __name__ == "__main__":
    main()

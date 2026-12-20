"""Compare classifiers on track-grouped folds, to justify the one train.py uses.

Models were chosen on SELECT_SEEDS. CONFIRM_SEEDS split the same tracks differently and were only
looked at afterwards, which guards against picking a model that was lucky on one split.

Run: python scripts/compare_models.py   (about 10 minutes)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import make_pipeline as chain
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import DATA, FOLDS, REPORTS, SEED, make_baseline, make_pipeline, track_level  # noqa: E402
from app.features import FEATURE_NAMES  # noqa: E402

SELECT_SEEDS = (42, 7, 99)
CONFIRM_SEEDS = (2024, 31337, 5)
MODELS = {
    "svm (used)": make_pipeline,
    "random forest (notebook)": make_baseline,
    "gradient boosting": lambda: HistGradientBoostingClassifier(learning_rate=0.06, max_iter=250, l2_regularization=1, random_state=SEED),
    "extra trees": lambda: ExtraTreesClassifier(500, random_state=SEED, n_jobs=-1),
    "logistic regression": lambda: chain(StandardScaler(), LogisticRegression(C=0.3, max_iter=2000)),
}


def main() -> None:
    df = pd.read_csv(DATA / "features_3_sec.csv")
    X, y = df[list(FEATURE_NAMES)].to_numpy(dtype=np.float64), df["label"].to_numpy()
    groups = df["filename"].str.rsplit(".", n=2).str[0].to_numpy()
    classes = np.unique(y)
    report: dict[str, dict[str, float]] = {}
    for phase, seeds in (("select", SELECT_SEEDS), ("confirm", CONFIRM_SEEDS)):
        scores: dict[str, list[float]] = {name: [] for name in [*MODELS, "svm + gradient boosting"]}
        for seed in seeds:
            for tr, te in StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=seed).split(X, y, groups):
                proba = {name: make().fit(X[tr], y[tr]).predict_proba(X[te]) for name, make in MODELS.items()}
                proba["svm + gradient boosting"] = (proba["svm (used)"] + proba["gradient boosting"]) / 2
                for name, p in proba.items():
                    scores[name].append(accuracy_score(*track_level(p, groups[te], y[te], classes)))
        report[phase] = {name: round(float(np.mean(s)), 3) for name, s in scores.items()}
        print(phase, json.dumps(report[phase], indent=2), flush=True)
    (REPORTS / "model_comparison.json").write_text(json.dumps(
        {"metric": "track accuracy, 5-fold cross-validation grouped by track", "select_seeds": SELECT_SEEDS,
         "confirm_seeds": CONFIRM_SEEDS, **report}, indent=2))


if __name__ == "__main__":
    main()

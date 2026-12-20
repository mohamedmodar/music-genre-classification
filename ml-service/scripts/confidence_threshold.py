"""How often is the model right at each confidence level? Used to choose the playlist "not sure" cut-off.

Uses the same track-grouped folds as train.py, so every track is scored by a model that never saw it.

Run: python scripts/confidence_threshold.py   (needs data/gtzan/features_3_sec.csv)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import DATA, FOLDS, REPORTS, SEED, make_pipeline  # noqa: E402
from app.features import FEATURE_NAMES  # noqa: E402


def main() -> None:
    df = pd.read_csv(DATA / "features_3_sec.csv")
    X = df[list(FEATURE_NAMES)].to_numpy(dtype=np.float64)
    y = df["label"].to_numpy()
    groups = df["filename"].str.rsplit(".", n=2).str[0].to_numpy()

    confidence, correct = [], []
    for tr, te in StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=SEED).split(X, y, groups):
        model = make_pipeline().fit(X[tr], y[tr])
        proba = pd.DataFrame(model.predict_proba(X[te]), columns=model.classes_)
        mean = proba.groupby(groups[te]).mean()
        truth = pd.Series(y[te]).groupby(groups[te]).first().loc[mean.index]
        confidence.extend(mean.max(axis=1))
        correct.extend(mean.idxmax(axis=1).to_numpy() == truth.to_numpy())
    confidence, correct = np.array(confidence), np.array(correct)

    rows = []
    for t in np.arange(0.20, 0.71, 0.05):
        sure = confidence >= t
        rows.append({
            "threshold": round(float(t), 2),
            "share_unsure": round(float((~sure).mean()), 3),
            "accuracy_when_sure": round(float(correct[sure].mean()), 3),
            "accuracy_when_unsure": round(float(correct[~sure].mean()), 3) if (~sure).any() else None,
            "share_of_mistakes_caught": round(float((~sure & ~correct).sum() / (~correct).sum()), 3),
        })
    REPORTS.mkdir(exist_ok=True)
    report = {"tracks": int(len(correct)), "overall_accuracy": round(float(correct.mean()), 3), "by_threshold": rows}
    (REPORTS / "confidence_threshold.json").write_text(json.dumps(report, indent=2))
    print(f"{len(correct)} tracks, overall accuracy {correct.mean():.3f}")
    print(pd.DataFrame(rows).to_string(index=False))


if __name__ == "__main__":
    main()

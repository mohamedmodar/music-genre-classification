"""Step 1 of 2: compare our extracted features with features_3_sec.csv on the sample WAVs.

Writes reports/extracted_samples.csv (our features for each sample slice) and prints
per-feature error in units of that feature's standard deviation across the dataset.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import librosa
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.features import FEATURE_NAMES, SAMPLE_RATE, extract_slice_features, split_into_slices  # noqa: E402

DATA = ROOT.parent / "data" / "gtzan"
REPORTS = ROOT / "reports"


def main() -> None:
    REPORTS.mkdir(exist_ok=True)
    df = pd.read_csv(DATA / "features_3_sec.csv")
    std = df[list(FEATURE_NAMES)].std().replace(0, np.nan)
    rows = []
    t0 = time.perf_counter()
    for wav in sorted((DATA / "samples").glob("*.wav")):
        track = wav.stem  # e.g. blues.00000
        y, sr = librosa.load(wav, sr=SAMPLE_RATE, mono=True)
        for k, seg in enumerate(split_into_slices(y)):
            ref = df[df.filename == f"{track}.{k}.wav"]
            if ref.empty:
                continue
            ours = extract_slice_features(seg, sr)
            rows.append({"filename": f"{track}.{k}.wav", **dict(zip(FEATURE_NAMES, ours))})
    elapsed = time.perf_counter() - t0
    ours_df = pd.DataFrame(rows)
    ours_df.to_csv(REPORTS / "extracted_samples.csv", index=False)

    ref_df = df.set_index("filename").loc[ours_df.filename, list(FEATURE_NAMES)].reset_index(drop=True)
    z = (ours_df[list(FEATURE_NAMES)] - ref_df).abs() / std
    summary = pd.DataFrame({"median_z": z.median(), "p90_z": z.quantile(0.9), "max_z": z.max()}).sort_values("median_z", ascending=False)
    print(f"slices compared: {len(ours_df)}  extraction time: {elapsed:.1f}s ({elapsed / len(ours_df) * 1000:.0f} ms/slice)")
    print(f"overall median |diff| = {np.nanmedian(z.values):.4f} std;  p90 = {np.nanquantile(z.values, 0.9):.4f} std")
    print(summary.head(12).to_string(float_format=lambda v: f"{v:.4f}"))
    summary.to_csv(REPORTS / "feature_error_by_column.csv")


if __name__ == "__main__":
    main()

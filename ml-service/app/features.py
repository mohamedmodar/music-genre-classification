"""Feature extraction matching the GTZAN `features_3_sec.csv` columns.

The dataset's own extraction script is not published. This reproduces the
columns with librosa defaults; on the GTZAN sample WAVs it lands within ~1-2 %
of the CSV for most features (exact matching is not possible across librosa
versions). See "Train/serve consistency" in ml-service/README.md for the measured gap
and its effect on predictions.
"""
from __future__ import annotations

import numpy as np
import librosa

SAMPLE_RATE = 22_050
# Every row of features_3_sec.csv has length == 66149, so slices are cut to exactly this many samples.
SLICE_SAMPLES = 66_149
N_MFCC = 20

_SPECTRAL = ("chroma_stft", "rms", "spectral_centroid", "spectral_bandwidth", "rolloff", "zero_crossing_rate", "harmony", "perceptr")

# Column order of features_3_sec.csv minus filename/label. The model depends on this order.
FEATURE_NAMES: tuple[str, ...] = (
    ("length",)
    + tuple(f"{n}_{s}" for n in _SPECTRAL for s in ("mean", "var"))
    + ("tempo",)
    + tuple(f"mfcc{i}_{s}" for i in range(1, N_MFCC + 1) for s in ("mean", "var"))
)
assert len(FEATURE_NAMES) == 58


def split_into_slices(y: np.ndarray) -> list[np.ndarray]:
    """Consecutive, non-overlapping slices of SLICE_SAMPLES. A trailing partial slice is dropped."""
    n = len(y) // SLICE_SAMPLES
    return [y[i * SLICE_SAMPLES : (i + 1) * SLICE_SAMPLES] for i in range(n)]


def extract_slice_features(seg: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    """58 features for one slice, in FEATURE_NAMES order."""
    if sr != SAMPLE_RATE:
        raise ValueError(f"expected {SAMPLE_RATE} Hz audio, got {sr}")
    if len(seg) != SLICE_SAMPLES:
        raise ValueError(f"expected {SLICE_SAMPLES} samples, got {len(seg)}")
    seg = np.ascontiguousarray(seg, dtype=np.float32)

    out: list[float] = [float(SLICE_SAMPLES)]

    def mean_var(x: np.ndarray) -> None:
        out.extend((float(np.mean(x)), float(np.var(x))))

    mean_var(librosa.feature.chroma_stft(y=seg, sr=sr))
    mean_var(librosa.feature.rms(y=seg))
    mean_var(librosa.feature.spectral_centroid(y=seg, sr=sr))
    mean_var(librosa.feature.spectral_bandwidth(y=seg, sr=sr))
    mean_var(librosa.feature.spectral_rolloff(y=seg, sr=sr))
    mean_var(librosa.feature.zero_crossing_rate(seg))
    harmonic, percussive = librosa.effects.hpss(seg)
    mean_var(harmonic)
    mean_var(percussive)
    tempo, _ = librosa.beat.beat_track(y=seg, sr=sr)
    out.append(float(np.atleast_1d(tempo)[0]))
    mfcc = librosa.feature.mfcc(y=seg, sr=sr, n_mfcc=N_MFCC)
    for row in mfcc:
        mean_var(row)

    vec = np.asarray(out, dtype=np.float64)
    if not np.all(np.isfinite(vec)):
        raise ValueError("feature extraction produced non-finite values")
    return vec


def extract_features(y: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Feature matrix of shape (n_slices, 58)."""
    slices = split_into_slices(y)
    if not slices:
        raise ValueError("audio is shorter than one slice")
    return np.vstack([extract_slice_features(s, sr) for s in slices])

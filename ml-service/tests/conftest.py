from __future__ import annotations

import io
from pathlib import Path

import joblib
import numpy as np
import pytest
import soundfile as sf
from sklearn.ensemble import RandomForestClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler

from app.features import FEATURE_NAMES, SAMPLE_RATE, SLICE_SAMPLES

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT.parent / "data" / "gtzan"
REAL_MODEL = ROOT / "models" / "genre_svm.joblib"
GENRES = ["blues", "classical", "country", "disco", "hiphop", "jazz", "metal", "pop", "reggae", "rock"]

needs_data = pytest.mark.skipif(not (DATA / "features_3_sec.csv").exists(), reason="GTZAN CSV not present (see data/README.md)")
needs_samples = pytest.mark.skipif(not (DATA / "samples" / "blues.00000.wav").exists(), reason="GTZAN sample WAVs not present")
needs_real_model = pytest.mark.skipif(not REAL_MODEL.exists(), reason="trained model not present; run scripts/train.py")


def make_audio(seconds: float, sr: int = SAMPLE_RATE, channels: int = 1, seed: int = 0) -> np.ndarray:
    """A chord plus a little noise: deterministic and not silent."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * sr)) / sr
    mono = 0.2 * (np.sin(2 * np.pi * 220 * t) + np.sin(2 * np.pi * 277 * t) + np.sin(2 * np.pi * 330 * t)) / 3
    mono = (mono + rng.normal(0, 0.01, len(t))).astype(np.float32)
    return mono if channels == 1 else np.stack([mono] * channels, axis=1)


def encode(y: np.ndarray, fmt: str, sr: int = SAMPLE_RATE) -> bytes:
    buf = io.BytesIO()
    subtype = {"WAV": "PCM_16", "FLAC": "PCM_16", "OGG": "VORBIS", "MP3": "MPEG_LAYER_III"}[fmt]
    sf.write(buf, y, sr, format=fmt, subtype=subtype)
    return buf.getvalue()


@pytest.fixture(scope="session")
def fake_model_path(tmp_path_factory) -> Path:
    """A tiny model with the real bundle layout, trained on random features. Fast and data-free."""
    rng = np.random.default_rng(0)
    X = rng.normal(size=(200, len(FEATURE_NAMES)))
    y = np.array(GENRES * 20)
    pipe = Pipeline([("scale", MinMaxScaler()), ("rf", RandomForestClassifier(n_estimators=10, random_state=0))]).fit(X, y)
    path = tmp_path_factory.mktemp("model") / "fake.joblib"
    joblib.dump({
        "pipeline": pipe, "classes": GENRES, "feature_names": list(FEATURE_NAMES),
        "sample_rate": SAMPLE_RATE, "slice_samples": SLICE_SAMPLES, "model_version": "test-fake",
        "metrics": {"track_grouped_cv": {"folds": 5, "track_accuracy_mean": 0.5, "slice_accuracy_mean": 0.4}},
    }, path)
    return path

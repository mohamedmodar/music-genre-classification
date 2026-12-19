"""Loads the trained bundle once and turns audio into predictions."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from .features import FEATURE_NAMES, SAMPLE_RATE, SLICE_SAMPLES, extract_slice_features, split_into_slices


class ModelLoadError(RuntimeError):
    pass


@dataclass(frozen=True)
class SlicePrediction:
    index: int
    start_sec: float
    end_sec: float
    genre: str
    confidence: float


@dataclass(frozen=True)
class Prediction:
    genre: str
    confidence: float
    scores: list[tuple[str, float]]  # sorted by confidence, descending
    slices: list[SlicePrediction]


class GenreModel:
    def __init__(self, bundle: dict[str, Any]) -> None:
        self.pipeline = bundle["pipeline"]
        self.classes: list[str] = list(bundle["classes"])
        self.version: str = bundle["model_version"]
        self.meta = {k: v for k, v in bundle.items() if k != "pipeline"}

    @classmethod
    def load(cls, path: Path) -> "GenreModel":
        # joblib uses pickle: only ever load the artifact produced by scripts/train.py.
        if not path.is_file():
            raise ModelLoadError(f"model file not found: {path}")
        try:
            bundle = joblib.load(path)
        except Exception as exc:
            raise ModelLoadError(f"model file could not be loaded: {exc}") from exc
        if tuple(bundle.get("feature_names", ())) != FEATURE_NAMES:
            raise ModelLoadError("model was trained on a different feature set than app/features.py produces")
        if bundle.get("sample_rate") != SAMPLE_RATE or bundle.get("slice_samples") != SLICE_SAMPLES:
            raise ModelLoadError("model sample rate or slice length does not match app/features.py")
        model = cls(bundle)
        if list(model.pipeline.classes_) != model.classes:
            raise ModelLoadError("model class order does not match its metadata")
        return model

    def warm_up(self) -> None:
        rng = np.random.default_rng(0)
        self.pipeline.predict_proba(extract_slice_features(rng.normal(0, 0.1, SLICE_SAMPLES).astype(np.float32))[None, :])

    def predict(self, y: np.ndarray, workers: int = 4) -> Prediction:
        slices = split_into_slices(y)
        if not slices:
            raise ValueError("audio is shorter than one slice")
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            X = np.vstack(list(pool.map(extract_slice_features, slices)))
        proba = self.pipeline.predict_proba(X)  # (n_slices, n_classes)
        mean = proba.mean(axis=0)
        order = np.argsort(-mean, kind="stable")
        seconds = SLICE_SAMPLES / SAMPLE_RATE
        slice_preds = [
            SlicePrediction(i, round(i * seconds, 3), round((i + 1) * seconds, 3), self.classes[int(p.argmax())], float(p.max()))
            for i, p in enumerate(proba)
        ]
        return Prediction(
            genre=self.classes[int(order[0])],
            confidence=float(mean[order[0]]),
            scores=[(self.classes[int(i)], float(mean[i])) for i in order],
            slices=slice_preds,
        )

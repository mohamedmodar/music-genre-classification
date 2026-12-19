from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _num(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or raw == "":
        return default
    value = float(raw)
    if value <= 0:
        raise ValueError(f"{name} must be positive")
    return value


@dataclass(frozen=True)
class Settings:
    model_path: Path
    max_upload_bytes: int
    max_duration_sec: float
    min_duration_sec: float
    extraction_workers: int

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            model_path=Path(os.getenv("MODEL_PATH", Path(__file__).resolve().parents[1] / "models" / "genre_svm.joblib")),
            max_upload_bytes=int(_num("MAX_UPLOAD_MB", 20) * 1024 * 1024),
            max_duration_sec=_num("MAX_DURATION_SEC", 600),
            # One full slice (66 149 samples at 22 050 Hz) is just over 3 s.
            min_duration_sec=_num("MIN_DURATION_SEC", 3.0),
            extraction_workers=int(_num("EXTRACTION_WORKERS", 4)),
        )

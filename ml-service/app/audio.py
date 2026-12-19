"""Audio validation and decoding. Nothing here trusts the filename or MIME type."""
from __future__ import annotations

import io
from dataclasses import dataclass

import librosa
import numpy as np
import soundfile as sf

from .errors import ServiceError
from .features import SAMPLE_RATE

SUPPORTED_FORMATS = ("wav", "flac", "ogg", "mp3")


def sniff_format(head: bytes) -> str | None:
    """Container type from the file's first bytes."""
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "wav"
    if head[:4] == b"fLaC":
        return "flac"
    if head[:4] == b"OggS":
        return "ogg"
    if head[:3] == b"ID3":
        return "mp3"
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE6) == 0xE2:  # MPEG layer III frame sync
        return "mp3"
    return None


@dataclass(frozen=True)
class DecodedAudio:
    samples: np.ndarray  # mono float32 at SAMPLE_RATE
    format: str
    duration_sec: float
    original_sample_rate: int
    offset_sec: float = 0.0  # where `samples` starts in the file (non-zero for a middle excerpt)


def decode(data: bytes, *, min_sec: float, max_sec: float, excerpt_sec: float | None = None) -> DecodedAudio:
    """Decode to mono at SAMPLE_RATE. With `excerpt_sec`, only that many seconds from the middle are decoded."""
    if not data:
        raise ServiceError("AUDIO_EMPTY", "The file is empty.", 400)
    fmt = sniff_format(data[:16])
    if fmt is None:
        raise ServiceError("UNSUPPORTED_MEDIA", "Unsupported file type. Use WAV, MP3, FLAC or OGG.", 415)

    try:
        info = sf.info(io.BytesIO(data))
    except Exception:
        raise ServiceError("AUDIO_UNREADABLE", "The file could not be decoded as audio. It may be damaged.", 422) from None
    duration = info.frames / info.samplerate if info.samplerate and info.frames > 0 else 0.0
    # Checked before the full decode so a huge file can't tie up the service.
    if duration > max_sec:
        raise ServiceError("AUDIO_TOO_LONG", f"The audio is {duration:.0f} s long; the limit is {max_sec:.0f} s.", 422)

    start, stop = 0, None
    if excerpt_sec is not None and duration > excerpt_sec:
        wanted = round(excerpt_sec * info.samplerate)
        start = (info.frames - wanted) // 2
        stop = start + wanted
    try:
        y, sr = sf.read(io.BytesIO(data), start=start, stop=stop, dtype="float32", always_2d=True)
    except Exception:
        raise ServiceError("AUDIO_UNREADABLE", "The file could not be decoded as audio. It may be damaged.", 422) from None
    y = y.mean(axis=1)  # same down-mix librosa.load uses
    if sr != SAMPLE_RATE:
        y = librosa.resample(y, orig_sr=sr, target_sr=SAMPLE_RATE)
    decoded = len(y) / SAMPLE_RATE
    if stop is None:
        duration = decoded  # measured from the samples, which is more reliable than the header
    if decoded < min_sec:
        raise ServiceError("AUDIO_TOO_SHORT", f"The audio is {decoded:.1f} s long; at least {min_sec:.0f} s is needed.", 422)
    if duration > max_sec:
        raise ServiceError("AUDIO_TOO_LONG", f"The audio is {duration:.0f} s long; the limit is {max_sec:.0f} s.", 422)
    if not np.all(np.isfinite(y)):
        raise ServiceError("AUDIO_UNREADABLE", "The file contains invalid audio samples.", 422)
    return DecodedAudio(np.ascontiguousarray(y, dtype=np.float32), fmt, duration, int(sr), start / sr)

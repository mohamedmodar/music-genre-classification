import numpy as np
import pytest

from app.audio import decode, sniff_format
from app.errors import ServiceError
from app.features import SAMPLE_RATE
from tests.conftest import encode, make_audio

LIMITS = {"min_sec": 3.0, "max_sec": 60.0}


@pytest.mark.parametrize("fmt,expected", [("WAV", "wav"), ("FLAC", "flac"), ("OGG", "ogg"), ("MP3", "mp3")])
def test_supported_formats_decode_to_mono_22050(fmt, expected):
    audio = decode(encode(make_audio(5), fmt), **LIMITS)
    assert audio.format == expected
    assert audio.samples.ndim == 1 and audio.samples.dtype == np.float32
    assert audio.duration_sec == pytest.approx(5, abs=0.1)


def test_stereo_44k_is_downmixed_and_resampled():
    audio = decode(encode(make_audio(4, sr=44_100, channels=2), "WAV", sr=44_100), **LIMITS)
    assert audio.original_sample_rate == 44_100
    assert len(audio.samples) == pytest.approx(4 * SAMPLE_RATE, abs=10)


def test_sniff_ignores_names_and_rejects_non_audio():
    assert sniff_format(b"RIFF\x00\x00\x00\x00WAVE") == "wav"
    assert sniff_format(b"RIFF\x00\x00\x00\x00AVI ") is None
    assert sniff_format(b"%PDF-1.7") is None
    assert sniff_format(b"") is None


def _code(data: bytes, **limits) -> str:
    with pytest.raises(ServiceError) as err:
        decode(data, **(limits or LIMITS))
    return err.value.code


def test_rejects_empty_file():
    assert _code(b"") == "AUDIO_EMPTY"


def test_rejects_unsupported_format():
    assert _code(b"%PDF-1.7 not audio at all") == "UNSUPPORTED_MEDIA"


def test_rejects_corrupted_audio_with_valid_magic_bytes():
    assert _code(b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 40) == "AUDIO_UNREADABLE"
    assert _code(b"fLaC" + b"\xff" * 200) == "AUDIO_UNREADABLE"


def test_rejects_too_short_and_too_long():
    assert _code(encode(make_audio(2), "WAV")) == "AUDIO_TOO_SHORT"
    assert _code(encode(make_audio(8), "WAV"), min_sec=3, max_sec=5) == "AUDIO_TOO_LONG"


@pytest.mark.parametrize("fmt", ["WAV", "FLAC", "OGG", "MP3"])
def test_excerpt_decodes_only_the_middle(fmt):
    # 4 s quiet, 8 s loud, 4 s quiet: an 8 s excerpt must be the loud part.
    loud = make_audio(8)
    y = np.concatenate([np.zeros(4 * SAMPLE_RATE, np.float32), loud, np.zeros(4 * SAMPLE_RATE, np.float32)])
    out = decode(encode(y, fmt), min_sec=3, max_sec=600, excerpt_sec=8)
    assert len(out.samples) == pytest.approx(8 * SAMPLE_RATE, abs=SAMPLE_RATE * 0.1)
    assert out.offset_sec == pytest.approx(4, abs=0.1)
    assert out.duration_sec == pytest.approx(16, abs=0.1)  # the whole track, not the excerpt
    half_second = SAMPLE_RATE // 2
    assert np.abs(out.samples[half_second:2 * half_second]).mean() > 0.02
    assert np.abs(out.samples[-2 * half_second:-half_second]).mean() > 0.02


def test_excerpt_longer_than_the_track_uses_all_of_it():
    out = decode(encode(make_audio(7), "WAV"), min_sec=3, max_sec=600, excerpt_sec=30)
    assert out.offset_sec == 0 and out.duration_sec == pytest.approx(7, abs=0.01)

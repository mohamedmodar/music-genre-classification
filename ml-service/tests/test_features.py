import numpy as np
import pandas as pd
import pytest
import librosa

from app.features import FEATURE_NAMES, SAMPLE_RATE, SLICE_SAMPLES, extract_features, extract_slice_features, split_into_slices
from tests.conftest import DATA, make_audio, needs_data, needs_samples


def test_feature_names_have_training_order():
    assert len(FEATURE_NAMES) == 58
    assert FEATURE_NAMES[:3] == ("length", "chroma_stft_mean", "chroma_stft_var")
    assert FEATURE_NAMES[16:19] == ("perceptr_var", "tempo", "mfcc1_mean")
    assert FEATURE_NAMES[-1] == "mfcc20_var"


@needs_data
def test_feature_names_match_csv_header_exactly():
    header = list(pd.read_csv(DATA / "features_3_sec.csv", nrows=0).columns)
    assert header[0] == "filename" and header[-1] == "label"
    assert tuple(header[1:-1]) == FEATURE_NAMES


def test_split_drops_trailing_partial_slice():
    y = np.zeros(SLICE_SAMPLES * 3 + 100, dtype=np.float32)
    slices = split_into_slices(y)
    assert len(slices) == 3 and all(len(s) == SLICE_SAMPLES for s in slices)
    assert split_into_slices(np.zeros(SLICE_SAMPLES - 1)) == []


def test_slice_features_shape_and_values():
    vec = extract_slice_features(make_audio(3.1)[:SLICE_SAMPLES])
    assert vec.shape == (58,)
    assert np.all(np.isfinite(vec))
    assert vec[0] == SLICE_SAMPLES  # length column is constant in training data
    assert 0 <= vec[FEATURE_NAMES.index("chroma_stft_mean")] <= 1


def test_slice_features_reject_wrong_length_or_rate():
    with pytest.raises(ValueError):
        extract_slice_features(np.zeros(SLICE_SAMPLES - 1, dtype=np.float32))
    with pytest.raises(ValueError):
        extract_slice_features(np.zeros(SLICE_SAMPLES, dtype=np.float32), sr=44_100)


def test_extract_features_matrix_and_short_audio():
    assert extract_features(make_audio(6.1)).shape == (2, 58)
    with pytest.raises(ValueError):
        extract_features(make_audio(2.0))


@needs_data
@needs_samples
def test_extraction_reproduces_csv_features():
    """Train/serve consistency: our features for GTZAN audio must sit very close to the CSV the model learned from."""
    df = pd.read_csv(DATA / "features_3_sec.csv")
    std = df[list(FEATURE_NAMES)].std().replace(0, np.nan).to_numpy()
    y, _ = librosa.load(DATA / "samples" / "blues.00000.wav", sr=SAMPLE_RATE)
    for k in (0, 4):
        ours = extract_slice_features(split_into_slices(y)[k])
        ref = df.loc[df.filename == f"blues.00000.{k}.wav", list(FEATURE_NAMES)].to_numpy()[0]
        z = np.abs(ours - ref) / std
        assert np.nanmedian(z) < 0.02, f"slice {k}: median error {np.nanmedian(z):.4f} std"
        assert np.nanmax(z) < 0.5, f"slice {k}: worst feature {FEATURE_NAMES[int(np.nanargmax(z))]}"

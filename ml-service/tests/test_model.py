import joblib
import numpy as np
import pytest

from app.model import GenreModel, ModelLoadError
from tests.conftest import GENRES, REAL_MODEL, make_audio, needs_real_model


def test_missing_model_file_fails_clearly(tmp_path):
    with pytest.raises(ModelLoadError, match="not found"):
        GenreModel.load(tmp_path / "nope.joblib")


def test_feature_mismatch_is_refused(tmp_path, fake_model_path):
    bundle = joblib.load(fake_model_path)
    bundle["feature_names"] = bundle["feature_names"][::-1]
    joblib.dump(bundle, tmp_path / "bad.joblib")
    with pytest.raises(ModelLoadError, match="feature set"):
        GenreModel.load(tmp_path / "bad.joblib")


def test_prediction_structure(fake_model_path):
    model = GenreModel.load(fake_model_path)
    result = model.predict(make_audio(9.2), workers=2)
    assert len(result.slices) == 3
    assert [g for g, _ in result.scores] == sorted([g for g, _ in result.scores], key=dict(result.scores).get, reverse=True)
    assert {g for g, _ in result.scores} == set(GENRES)
    assert sum(c for _, c in result.scores) == pytest.approx(1.0)
    assert result.genre == result.scores[0][0] and result.confidence == result.scores[0][1]
    assert result.slices[1].start_sec == pytest.approx(3.0, abs=0.01)


@needs_real_model
def test_real_model_loads_with_metrics():
    model = GenreModel.load(REAL_MODEL)
    assert model.classes == GENRES
    cv = model.meta["metrics"]["track_grouped_cv"]
    assert 0 < cv["track_accuracy_mean"] < 1

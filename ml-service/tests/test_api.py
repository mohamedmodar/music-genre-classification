import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.model import GenreModel
from tests.conftest import DATA, GENRES, encode, make_audio, needs_real_model, needs_samples


@pytest.fixture
def client(fake_model_path):
    settings = Settings(model_path=fake_model_path, max_upload_bytes=2 * 1024 * 1024, max_duration_sec=30,
                        min_duration_sec=3, extraction_workers=2)
    with TestClient(create_app(settings), raise_server_exceptions=False) as c:
        yield c


def post(client, data: bytes, name="clip.wav"):
    return client.post("/predict", files={"file": (name, data, "application/octet-stream")})


def test_health_and_model_info(client):
    assert client.get("/health").json() == {"status": "ok", "modelVersion": "test-fake"}
    info = client.get("/model/info").json()
    assert info["genres"] == GENRES and info["featureCount"] == 58
    assert "don't read it as a probability" in info["confidenceNote"]


def test_predict_valid_wav_structure(client):
    res = post(client, encode(make_audio(7), "WAV"))
    assert res.status_code == 200
    body = res.json()
    assert len(body["segments"]) == 2
    assert [p["genre"] for p in body["predictions"]] and len(body["predictions"]) == 10
    assert body["predictedGenre"] == body["predictions"][0]["genre"]
    confidences = [p["confidence"] for p in body["predictions"]]
    assert confidences == sorted(confidences, reverse=True)
    assert sum(confidences) == pytest.approx(1, abs=0.01)
    assert body["modelVersion"] == "test-fake" and body["format"] == "wav"
    assert body["durationSec"] == pytest.approx(7, abs=0.05)


def test_predict_mp3(client):
    assert post(client, encode(make_audio(4), "MP3"), "clip.mp3").status_code == 200


@pytest.mark.parametrize("data,status,code", [
    (b"", 400, "AUDIO_EMPTY"),
    (b"%PDF-1.7 renamed to .wav", 415, "UNSUPPORTED_MEDIA"),
    (b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 40, 422, "AUDIO_UNREADABLE"),
])
def test_predict_rejects_bad_input(client, data, status, code):
    res = post(client, data)
    assert res.status_code == status and res.json()["error"]["code"] == code


def test_predict_rejects_short_long_and_large(client):
    assert post(client, encode(make_audio(2), "WAV")).json()["error"]["code"] == "AUDIO_TOO_SHORT"
    assert post(client, encode(make_audio(31), "FLAC")).json()["error"]["code"] == "AUDIO_TOO_LONG"
    res = post(client, encode(make_audio(50), "WAV"))  # ~2.2 MB > 2 MB limit
    assert res.status_code == 413 and res.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_missing_file_field(client):
    res = client.post("/predict", data={"other": "x"})
    assert res.status_code == 400 and res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_unexpected_inference_failure_hides_details(client, monkeypatch):
    def boom(self, *a, **k):
        raise RuntimeError("secret internal detail /srv/models")
    monkeypatch.setattr(GenreModel, "predict", boom)
    res = post(client, encode(make_audio(4), "WAV"))
    assert res.status_code == 500
    assert res.json() == {"error": {"code": "INFERENCE_FAILED", "message": "The audio could not be analysed because of an internal error."}}
    assert "secret" not in res.text


@needs_real_model
@needs_samples
def test_real_model_end_to_end_on_gtzan_sample():
    with TestClient(create_app()) as c:
        body = post(c, (DATA / "samples" / "classical.00000.wav").read_bytes()).json()
    assert len(body["segments"]) == 10
    # This track is in the training data, so this checks the pipeline is wired correctly, not accuracy.
    assert body["predictedGenre"] == "classical"


def test_excerpt_limits_slices_and_keeps_track_times(client):
    data = encode(make_audio(24), "FLAC")
    res = client.post("/predict?excerptSec=12", files={"file": ("a.flac", data)})
    body = res.json()
    assert res.status_code == 200 and len(body["segments"]) == 4  # a slice is just under 3 s
    assert body["segments"][0]["startSec"] == pytest.approx(6, abs=0.05)
    assert body["durationSec"] == pytest.approx(24, abs=0.05)


def test_excerpt_must_be_sensible(client):
    res = client.post("/predict?excerptSec=1", files={"file": ("a.wav", encode(make_audio(7), "WAV"))})
    assert res.status_code == 400 and "excerptSec" in res.json()["error"]["message"]

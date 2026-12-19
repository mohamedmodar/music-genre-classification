"""TuneTag ML inference service. Internal: only the Node API should call it."""
from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import FastAPI, File, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from .audio import SUPPORTED_FORMATS, decode
from .config import Settings
from .errors import ServiceError
from .features import FEATURE_NAMES, SAMPLE_RATE, SLICE_SAMPLES
from .model import GenreModel

log = logging.getLogger("tunetag.ml")

CONFIDENCE_NOTE = (
    "Confidence is the classifier's score for a genre, averaged over 3-second slices. "
    "The score has not been checked against real-world accuracy, so don't read it as a probability."
)


class GenreScore(BaseModel):
    genre: str
    confidence: float


class Segment(BaseModel):
    index: int
    startSec: float
    endSec: float
    genre: str
    confidence: float


class PredictResponse(BaseModel):
    predictedGenre: str
    confidence: float
    predictions: list[GenreScore]
    segments: list[Segment]
    modelVersion: str
    durationSec: float
    analyzedSec: float
    format: str
    processingMs: int


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}})


def create_app(settings: Settings | None = None, model: GenreModel | None = None) -> FastAPI:
    settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Loaded once at startup. A missing or mismatched model stops the service from starting
        # instead of failing on the first request.
        app.state.model = model or GenreModel.load(settings.model_path)
        # librosa compiles parts of itself (numba) on first use; pay that cost now, not on a user's request.
        app.state.model.warm_up()
        log.info("loaded model %s", app.state.model.version)
        yield

    app = FastAPI(title="TuneTag ML service", version="1.0.0", lifespan=lifespan)
    app.state.settings = settings

    @app.exception_handler(ServiceError)
    async def _service_error(_: Request, exc: ServiceError):
        return _error(exc.status, exc.code, exc.message)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError):
        if any("excerptSec" in e.get("loc", ()) for e in exc.errors()):
            return _error(400, "VALIDATION_ERROR", "excerptSec must be a number from 6 to 600.")
        return _error(400, "VALIDATION_ERROR", "Send the audio as multipart/form-data in a field named 'file'.")

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception):
        log.exception("unhandled error")  # details go to the log, never to the caller
        return _error(500, "INFERENCE_FAILED", "The audio could not be analysed because of an internal error.")

    @app.get("/health")
    def health(request: Request):
        return {"status": "ok", "modelVersion": request.app.state.model.version}

    @app.get("/model/info")
    def model_info(request: Request):
        m: GenreModel = request.app.state.model
        cv = m.meta.get("metrics", {}).get("track_grouped_cv", {})
        return {
            "modelVersion": m.version,
            "algorithm": "Support vector machine (RBF, C=3) on quantile-normalised features",
            "genres": m.classes,
            "featureCount": len(FEATURE_NAMES),
            "sampleRate": SAMPLE_RATE,
            "sliceSeconds": round(SLICE_SAMPLES / SAMPLE_RATE, 3),
            "trainedAt": m.meta.get("trained_at"),
            "trainingData": "GTZAN features_3_sec.csv",
            "evaluation": {
                "method": f"{cv.get('folds')}-fold cross-validation grouped by track",
                "trackAccuracy": cv.get("track_accuracy_mean"),
                "sliceAccuracy": cv.get("slice_accuracy_mean"),
            },
            "confidenceNote": CONFIDENCE_NOTE,
            "limits": {
                "formats": list(SUPPORTED_FORMATS),
                "maxUploadBytes": settings.max_upload_bytes,
                "minDurationSec": settings.min_duration_sec,
                "maxDurationSec": settings.max_duration_sec,
            },
        }

    @app.post("/predict", response_model=PredictResponse)
    def predict(
        request: Request,
        file: Annotated[UploadFile, File()],
        excerptSec: Annotated[float | None, Query(ge=6, le=600, description="Analyse only this many seconds from the middle")] = None,
    ):
        started = time.perf_counter()
        data = file.file.read(settings.max_upload_bytes + 1)
        if len(data) > settings.max_upload_bytes:
            raise ServiceError("FILE_TOO_LARGE", f"The file is larger than {settings.max_upload_bytes // (1024 * 1024)} MB.", 413)
        audio = decode(data, min_sec=settings.min_duration_sec, max_sec=settings.max_duration_sec, excerpt_sec=excerptSec)
        m: GenreModel = request.app.state.model
        result = m.predict(audio.samples, workers=settings.extraction_workers)
        return PredictResponse(
            predictedGenre=result.genre,
            confidence=round(result.confidence, 4),
            predictions=[GenreScore(genre=g, confidence=round(c, 4)) for g, c in result.scores],
            segments=[
                Segment(index=s.index, startSec=round(audio.offset_sec + s.start_sec, 3), endSec=round(audio.offset_sec + s.end_sec, 3),
                        genre=s.genre, confidence=round(s.confidence, 4))
                for s in result.slices
            ],
            modelVersion=m.version,
            durationSec=round(audio.duration_sec, 2),
            analyzedSec=round(len(result.slices) * SLICE_SAMPLES / SAMPLE_RATE, 2),
            format=audio.format,
            processingMs=int((time.perf_counter() - started) * 1000),
        )

    return app


app = create_app()

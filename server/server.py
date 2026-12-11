"""Local Cohere Transcribe 2.0 sidecar serving the OpenAI-compatible transcriptions API."""

import asyncio
import os
import tempfile
from contextlib import asynccontextmanager

import torch
import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

MODEL_ID = os.environ.get("STT_MODEL_ID", "CohereLabs/cohere-transcribe-2.0")
HOST = "127.0.0.1"
PORT = int(os.environ.get("STT_PORT", "18230"))
LANGUAGES = {"ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh"}

state: dict = {}


def select_device() -> str:
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def load_model() -> None:
    processor = AutoProcessor.from_pretrained(MODEL_ID)
    device = select_device()
    dtype = torch.float32 if device == "cpu" else torch.float16
    model = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL_ID, torch_dtype=dtype)
    model.to(device).eval()
    state["processor"] = processor
    state["model"] = model
    state["lock"] = asyncio.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await run_in_threadpool(load_model)
    yield
    state.clear()


app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/health")
async def health() -> dict:
    model = state.get("model")
    return {"status": "ok", "loaded": model is not None, "device": str(model.device) if model is not None else None}


CONFIG = {"stopKey": "Enter"}


@app.get("/v1/config")
async def get_config() -> dict:
    return CONFIG


@app.put("/v1/config")
async def put_config(body: dict) -> dict:
    if isinstance(body.get("stopKey"), str) and body["stopKey"]:
        CONFIG["stopKey"] = body["stopKey"]
    return CONFIG


def transcribe_sync(wav_path: str, language: str | None) -> str:
    processor = state["processor"]
    model = state["model"]
    inputs = processor.apply_transcription_request(wav_path, language=language).to(model.device, dtype=model.dtype)
    with torch.inference_mode():
        outputs = model.generate(**inputs)
    return processor.decode(outputs, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"])[0]


@app.post("/v1/audio/transcriptions")
async def transcribe(file: UploadFile = File(...), language: str | None = Form(None)) -> dict:
    if language is not None and language not in LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language: {language!r}")
    suffix = os.path.splitext(file.filename or "audio.wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(await file.read())
        wav_path = tmp.name
    try:
        async with state["lock"]:
            text = await run_in_threadpool(transcribe_sync, wav_path, language)
    finally:
        os.unlink(wav_path)
    return {"text": text}


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
import base64
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import sqlite3
import subprocess
import wave
from contextlib import closing, contextmanager
from datetime import date
from pathlib import Path
from functools import lru_cache
from threading import Lock
from typing import Annotated, Literal

import httpx
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Response, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, StringConstraints

ROOT = Path(__file__).resolve().parent.parent
DB = Path(os.environ.get("JANMITRA_DB", ROOT / "data" / "cases.db"))
ESPEAK = shutil.which("espeak-ng")
TELUGU_MODEL = Path(os.getenv("JANMITRA_TELUGU_MODEL", "/opt/voices/te_IN-padmavathi-medium.onnx"))
TELUGU_CONFIG = TELUGU_MODEL.with_suffix(".onnx.json")
telugu_speech_lock = Lock()
LANGUAGES = Literal["te-IN", "en-IN"]
OUTCOMES = Literal["unclear", "missing", "pending", "received"]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]
app = FastAPI(title="JanMitra", docs_url=None, redoc_url=None, openapi_url=None)


@contextmanager
def connect():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DB, timeout=10)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS cases (
                token_hash TEXT PRIMARY KEY, intake TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'new');
            CREATE TABLE IF NOT EXISTS visits (
                id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL REFERENCES cases(token_hash),
                note TEXT NOT NULL, outcome TEXT NOT NULL, follow_up TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                request_id TEXT NOT NULL, UNIQUE (token_hash, request_id));
            CREATE TABLE IF NOT EXISTS provider_usage (
                token_hash TEXT NOT NULL,
                day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (token_hash, day));
        """)
        yield db


def fingerprint(token):
    return hashlib.sha256(token.encode()).hexdigest()


def authorize(authorization: Annotated[str | None, Header()] = None):
    if not authorization or not re.fullmatch(r"Bearer [A-Za-z0-9_-]{43}", authorization):
        raise HTTPException(401, "Case access key required")
    token_hash = fingerprint(authorization[7:])
    with connect() as db:
        if not db.execute("SELECT 1 FROM cases WHERE token_hash=?", (token_hash,)).fetchone():
            raise HTTPException(401, "Case access key not found")
    return token_hash


Case = Annotated[str, Depends(authorize)]


def read_case(db, token_hash):
    record = dict(db.execute("SELECT intake,status FROM cases WHERE token_hash=?", (token_hash,)).fetchone())
    record["visits"] = [dict(row) for row in db.execute(
        "SELECT note,outcome,follow_up,created_at FROM visits WHERE token_hash=? ORDER BY id", (token_hash,)
    )]
    return record


class Intake(BaseModel):
    note: Note
    status: Literal["new", "pending", "unclear"]


class Visit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: Note
    outcome: OUTCOMES
    follow_up: date | None = None
    request_id: Annotated[str, StringConstraints(pattern=r"^[a-f0-9-]{36}$")]


class Speech(BaseModel):
    text: Note
    language: LANGUAGES


@app.middleware("http")
async def private_responses(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/api/health")
def health():
    with connect() as db:
        db.execute("SELECT 1").fetchone()
    neural = has_telugu_voice()
    return {"status": "ok", "speech": bool(os.getenv("SARVAM_API_KEY")),
            "offline_speech": bool(ESPEAK) or neural, "telugu_neural": neural}


@app.post("/api/cases", status_code=201)
def create_case():
    token = secrets.token_urlsafe(32)
    with connect() as db:
        db.execute("INSERT INTO cases(token_hash) VALUES (?)", (fingerprint(token),))
    return {"token": token}


@app.get("/api/case")
def get_case(token_hash: Case):
    with connect() as db:
        return read_case(db, token_hash)


@app.put("/api/case/intake")
def save_intake(payload: Intake, token_hash: Case):
    with connect() as db:
        db.execute("""
            UPDATE cases SET intake=?, status=CASE
                WHEN status='received' OR EXISTS(SELECT 1 FROM visits WHERE token_hash=?) THEN status
                ELSE ? END WHERE token_hash=?
        """, (payload.note, token_hash, payload.status, token_hash))
        return read_case(db, token_hash)


@app.post("/api/case/visits")
def save_visit(payload: Visit, token_hash: Case):
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM visits WHERE token_hash=? AND request_id=?",
                      (token_hash, payload.request_id)).fetchone():
            return read_case(db, token_hash)
        if read_case(db, token_hash)["status"] == "received":
            raise HTTPException(409, "The case is closed")
        db.execute("INSERT INTO visits(token_hash,note,outcome,follow_up,request_id) VALUES (?,?,?,?,?)",
                   (token_hash, payload.note, payload.outcome, payload.follow_up, payload.request_id))
        db.execute("UPDATE cases SET status=? WHERE token_hash=?", (payload.outcome, token_hash))
        return read_case(db, token_hash)


@app.delete("/api/case", status_code=204)
def delete_case(token_hash: Case):
    with connect() as db:
        db.execute("DELETE FROM visits WHERE token_hash=?", (token_hash,))
        db.execute("DELETE FROM cases WHERE token_hash=?", (token_hash,))


def provider_headers(token_hash):
    key = os.getenv("SARVAM_API_KEY")
    if not key:
        raise HTTPException(503, "Speech provider is unavailable")
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT COALESCE(SUM(count),0) FROM provider_usage WHERE day=date('now')").fetchone()[0] >= 250:
            raise HTTPException(429, "Daily speech limit reached")
        db.execute("""
            INSERT INTO provider_usage(token_hash,day,count) VALUES (?,date('now'),1)
            ON CONFLICT(token_hash,day) DO UPDATE SET count=count+1
        """, (token_hash,))
    return {"api-subscription-key": key}


def provider(path, headers, **kwargs):
    try:
        result = httpx.post("https://api.sarvam.ai/" + path, headers=headers, timeout=25, **kwargs)
        result.raise_for_status()
        return result.json()
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, "Speech provider request failed") from error


@app.post("/api/speech/transcribe")
def transcribe(token_hash: Case, language: Annotated[LANGUAGES, Form()], audio: UploadFile = File()):
    data = audio.file.read(3_000_001)
    if not data or len(data) > 3_000_000:
        raise HTTPException(413, "Audio must be under 3 MB")
    mime = (audio.content_type or "").split(";")[0]
    extensions = {"audio/webm": "webm", "audio/mp4": "mp4", "audio/wav": "wav", "audio/ogg": "ogg"}
    if mime not in extensions:
        raise HTTPException(415, "Audio format is unsupported")
    result = provider("speech-to-text", provider_headers(token_hash),
                      files={"file": ("recording." + extensions[mime], data, mime)},
                      data={"model": "saaras:v4", "mode": "transcribe", "language_code": language})
    transcript = result.get("transcript")
    if not isinstance(transcript, str) or not transcript.strip():
        raise HTTPException(502, "No transcript returned")
    return {"transcript": transcript[:1200]}


@lru_cache(maxsize=1)
def telugu_voice():
    from piper import PiperVoice
    return PiperVoice.load(TELUGU_MODEL)


def has_telugu_voice():
    return TELUGU_MODEL.is_file() and TELUGU_CONFIG.is_file() and TELUGU_MODEL.stat().st_size > 0


def synthesize_telugu(text):
    from piper import SynthesisConfig

    output = io.BytesIO()
    with telugu_speech_lock, wave.open(output, "wb") as audio:
        telugu_voice().synthesize_wav(text, audio, syn_config=SynthesisConfig(length_scale=1.12))
    return output.getvalue()


def synthesize_offline(payload):
    try:
        if payload.language == "te-IN" and has_telugu_voice():
            return Response(synthesize_telugu(payload.text), media_type="audio/wav")
        if not ESPEAK:
            raise HTTPException(503, "Offline playback is unavailable")
        audio = subprocess.run(
            [ESPEAK, "-v", payload.language.split("-")[0], "-s", "145", "--stdout", "--stdin"],
            input=payload.text.encode("utf-8"), capture_output=True, timeout=8, check=True,
        ).stdout
    except (ImportError, OSError, ValueError, RuntimeError, wave.Error, subprocess.SubprocessError) as error:
        raise HTTPException(502, "Offline playback failed") from error
    if not audio.startswith(b"RIFF"):
        raise HTTPException(502, "Offline playback returned no audio")
    return Response(audio, media_type="audio/wav")


@app.post("/api/speech/speak")
def speak(payload: Speech, authorization: Annotated[str | None, Header()] = None):
    if not os.getenv("SARVAM_API_KEY"):
        if ESPEAK or (payload.language == "te-IN" and has_telugu_voice()):
            return synthesize_offline(payload)
        raise HTTPException(503, "Speech provider is unavailable")
    token_hash = authorize(authorization)
    result = provider("text-to-speech", provider_headers(token_hash),
                      json={"text": payload.text, "language_code": payload.language,
                            "model": "bulbul:v3", "speaker": "shubh"})
    try:
        audio = base64.b64decode(result["audios"][0], validate=True)
    except (ValueError, IndexError, KeyError, TypeError) as error:
        raise HTTPException(502, "No playable audio returned") from error
    return Response(audio, media_type="audio/wav")


class Analysis(BaseModel):
    note: Note


@app.post("/api/case/suggest")
def suggest_outcome(payload: Analysis, token_hash: Case):
    result = provider("v1/chat/completions", provider_headers(token_hash), json={
        "model": "sarvam-105b-conversations",
        "temperature": 0,
        "max_tokens": 50,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": (
                "Classify the citizen's account. Return JSON with only outcome. "
                "Use missing only if the office asked for an additional document. "
                "Use pending only for an explicitly pending application. Otherwise use unclear. "
                "Do not include names, dates, procedural facts, or other text."
            )},
            {"role": "user", "content": payload.note},
        ],
    })
    try:
        outcome = json.loads(result["choices"][0]["message"]["content"])["outcome"]
    except (ValueError, TypeError, IndexError, KeyError):
        outcome = "unclear"
    return {"outcome": outcome if outcome in ("missing", "pending", "unclear") else "unclear"}


if (ROOT / "dist").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="frontend")

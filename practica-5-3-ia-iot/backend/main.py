"""
Servicio Auxiliar FastAPI de Interpretación de Voz mediante IA (Práctica 5.3).
Expone únicamente GET /voice/health y POST /voice/interpret sin alterar las 21 APIs
principales ni escribir directamente en RDS o /movimientos.
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Deque, Dict, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from providers import (
    ProveedorConfigError,
    ProveedorQuotaError,
    crear_proveedor,
    diagnosticar_proveedores,
)
from schemas import RespuestaInterpretacionVoz, validar_y_normalizar_propuesta

load_dotenv(Path(__file__).resolve().parent / ".env")

ORIGENES_DEFAULT = [
    "https://andres0524e.github.io",
    "https://iot-vehiculo-control-backend.vercel.app",
    "http://127.0.0.1:5500",
    "http://localhost:5500",
]

MIME_PERMITIDOS = {
    "audio/webm",
    "audio/ogg",
    "audio/mp4",
    "audio/mpeg",
    "audio/wav",
    "audio/aac",
    "audio/x-m4a",
}


def _parse_cors_origins(raw: str | None) -> list[str]:
    if not raw:
        return list(ORIGENES_DEFAULT)
    items = [p.strip() for p in raw.split(",") if p.strip() and p.strip() != "*"]
    return items or list(ORIGENES_DEFAULT)


MAX_AUDIO_BYTES = int(os.getenv("VOICE_MAX_AUDIO_BYTES", "2097152"))
MAX_DURATION_S = float(os.getenv("VOICE_MAX_DURATION_S", "8.0"))
PROVIDER_TIMEOUT_S = float(os.getenv("VOICE_PROVIDER_TIMEOUT_S", "15.0"))
RATE_LIMIT_PER_MIN = int(os.getenv("VOICE_RATE_LIMIT_PER_MIN", "20"))
REQUIRE_AUTH = os.getenv("VOICE_REQUIRE_AUTH", "false").strip().lower() in {"1", "true", "yes", "si"}
VOICE_API_KEY = os.getenv("VOICE_API_KEY", "").strip()

_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)

app = FastAPI(
    title="Servicio Auxiliar IA Voz · Práctica 5.3",
    description="Interpreta audio o texto en español mediante Gemini o Groq y devuelve propuestas JSON validadas.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_parse_cors_origins(os.getenv("CORS_ORIGINS")),
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Guest-Token", "X-Voice-Api-Key"],
)


def _verificar_rate_limit(client_ip: str) -> None:
    ahora = time.monotonic()
    bucket = _rate_buckets[client_ip or "desconocido"]
    while bucket and ahora - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT_PER_MIN:
        raise HTTPException(
            status_code=429,
            detail=f"Límite de peticiones alcanzado ({RATE_LIMIT_PER_MIN}/min). Espera unos segundos.",
        )
    bucket.append(ahora)


def _verificar_autenticacion(request: Request) -> None:
    if not REQUIRE_AUTH:
        return
    auth = request.headers.get("Authorization", "")
    guest_token = request.headers.get("X-Guest-Token", "")
    api_key = request.headers.get("X-Voice-Api-Key", "")

    tiene_bearer = auth.lower().startswith("bearer ") and len(auth.split(" ", 1)[1].strip()) >= 8
    tiene_guest = len(guest_token.strip()) >= 8
    tiene_clave_aux = bool(VOICE_API_KEY) and api_key.strip() == VOICE_API_KEY

    if not (tiene_bearer or tiene_guest or tiene_clave_aux):
        raise HTTPException(
            status_code=401,
            detail="Autenticación requerida para usar el servicio auxiliar de voz.",
        )


@app.get("/voice/health")
def health_voz() -> dict:
    """Verifica disponibilidad del servicio auxiliar y estado de proveedores IA."""
    return {
        "status": "ok",
        "servicio": "voice-ai-5.3",
        "proveedores": diagnosticar_proveedores(),
        "limites": {
            "max_audio_bytes": MAX_AUDIO_BYTES,
            "max_duracion_s": MAX_DURATION_S,
            "rate_limit_por_min": RATE_LIMIT_PER_MIN,
            "timeout_s": PROVIDER_TIMEOUT_S,
        },
    }


@app.post("/voice/interpret", response_model=RespuestaInterpretacionVoz)
async def interpretar_voz(
    request: Request,
    proveedor: str = Form(default="gemini"),
    duracion_s: Optional[float] = Form(default=None),
    texto_prueba: Optional[str] = Form(default=None),
    requerir_wake_word: bool = Form(default=True),
    palabra_clave: str = Form(default="gemi"),
    audio: Optional[UploadFile] = File(default=None),
) -> RespuestaInterpretacionVoz:
    """
    Recibe audio (FormData) o texto_prueba, invoca Gemini o Groq y retorna una propuesta JSON validada.
    Nunca ejecuta comandos ni escribe en RDS.
    """
    _verificar_autenticacion(request)
    _verificar_rate_limit(request.client.host if request.client else "cliente")

    if duracion_s is not None and (duracion_s <= 0 or duracion_s > MAX_DURATION_S + 0.5):
        raise HTTPException(
            status_code=400,
            detail=f"Duración de audio fuera de rango permitido (máximo {MAX_DURATION_S:.0f} s).",
        )

    try:
        adapter = crear_proveedor(proveedor)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    inicio_ms = time.perf_counter()

    if audio is not None:
        mime_base = str(audio.content_type or "audio/webm").split(";")[0].strip().lower()
        if mime_base and mime_base not in MIME_PERMITIDOS:
            raise HTTPException(
                status_code=415,
                detail=f"Formato MIME no soportado ({mime_base}). Usa WebM, MP4, Ogg, WAV o MP3.",
            )

        audio_bytes = await audio.read()
        if not audio_bytes:
            raise HTTPException(status_code=400, detail="El archivo de audio está vacío.")
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"El audio excede el límite permitido de {MAX_AUDIO_BYTES // (1024 * 1024)} MB.",
            )

        try:
            raw_json = await asyncio.wait_for(
                asyncio.to_thread(
                    adapter.interpretar_audio,
                    audio_bytes,
                    mime_base,
                    audio.filename or "comando.webm",
                    requerir_wake_word,
                    palabra_clave,
                ),
                timeout=PROVIDER_TIMEOUT_S,
            )
        except ProveedorConfigError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ProveedorQuotaError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except asyncio.TimeoutError as exc:
            raise HTTPException(status_code=504, detail="Tiempo de espera agotado al consultar el proveedor IA.") from exc
        except (json.JSONDecodeError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"La IA devolvió JSON inválido: {exc}") from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Error del proveedor IA ({adapter.nombre}): {exc}") from exc

        latencia_ms = int((time.perf_counter() - inicio_ms) * 1000)
        return validar_y_normalizar_propuesta(
            raw_json,
            adapter.nombre,
            adapter.modelo,
            latencia_ms,
            requerir_wake_word=requerir_wake_word,
            palabra_clave=palabra_clave,
        )

    texto_limpio = str(texto_prueba or "").strip()
    if texto_limpio:
        if len(texto_limpio) > 300:
            raise HTTPException(status_code=400, detail="El texto de prueba excede 300 caracteres.")
        try:
            raw_json = await asyncio.wait_for(
                asyncio.to_thread(adapter.interpretar_texto, texto_limpio, requerir_wake_word, palabra_clave),
                timeout=PROVIDER_TIMEOUT_S,
            )
        except ProveedorConfigError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ProveedorQuotaError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except asyncio.TimeoutError as exc:
            raise HTTPException(status_code=504, detail="Tiempo de espera agotado al consultar el proveedor IA.") from exc
        except (json.JSONDecodeError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"La IA devolvió JSON inválido: {exc}") from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Error del proveedor IA ({adapter.nombre}): {exc}") from exc

        latencia_ms = int((time.perf_counter() - inicio_ms) * 1000)
        return validar_y_normalizar_propuesta(
            raw_json,
            adapter.nombre,
            adapter.modelo,
            latencia_ms,
            texto_limpio,
            requerir_wake_word=requerir_wake_word,
            palabra_clave=palabra_clave,
        )

    raise HTTPException(status_code=400, detail="Envía un archivo 'audio' o el campo 'texto_prueba'.")

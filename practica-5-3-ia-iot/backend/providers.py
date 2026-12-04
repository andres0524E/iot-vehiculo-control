"""
Adaptadores intercambiables de proveedores IA gratuitos (Google Gemini y Groq)
para interpretar instrucciones en español sin acoplar rutas REST ni lógica de UI.
"""

from __future__ import annotations

import json
import os
from abc import ABC, abstractmethod
from typing import Any, Dict

from schemas import PropuestaIARaw


INSTRUCCION_SISTEMA = """Eres "Gemi", el intérprete estricto de comandos por voz en español para una excavadora IoT virtual (Excavator 3000).
Tu función es escuchar el audio (o leer el texto), razonar el significado real en español (incluyendo frases indirectas o direcciones contrarias) y proponer UN SOLO comando del catálogo autorizado:
- codigo "1": AVANZAR (avanza, adelante, mueve hacia delante, dirección contraria de atrás)
- codigo "2": RETROCEDER (retrocede, atrás, reversa, dirección contraria de adelante)
- codigo "3": GIRAR_PALANCA_IZQUIERDA (palanca izquierda, cabina izquierda, opuesto de palanca derecha)
- codigo "4": GIRAR_PALANCA_DERECHA (palanca derecha, cabina derecha, opuesto de palanca izquierda)
- codigo "5": BAJAR_BRAZO (baja el brazo, baja la pala, lo opuesto de subir el brazo)
- codigo "6": SUBIR_BRAZO (sube el brazo, levanta la pala, lo opuesto de bajar el brazo)
- codigo "7": GIRAR_DERECHA (gira a la derecha, oruga derecha, lado contrario de la izquierda)
- codigo "8": GIRAR_IZQUIERDA (gira a la izquierda, oruga izquierda, lado contrario de la derecha)
- codigo "9": DETENER (detente, alto, para, parar, quédate quieto)
- codigo "10": SONIDO (sonido, claxon, bocina, avisa que pasamos)
- codigo "11": LED (prende la luz, enciende el led, está oscuro / alumbra)
- codigo "12": DEMO_SOFTWARE (inicia demo, secuencia demo)
- codigo "13": giro 90 izq (gira noventa grados a la izquierda)
- codigo "14": giro 90 der (gira noventa grados a la derecha)
- codigo "15": vuelta 360 (da una vuelta completa de trescientos sesenta grados)

RAZONAMIENTO SEMÁNTICO DE PETICIONES COMPLEJAS:
- Si el usuario expresa una dirección opuesta o contraria, resuelve la intención final:
  * "Gemi, ve a la dirección contraria de adelante" / "lo opuesto a avanzar" -> codigo "2" (RETROCEDER).
  * "Gemi, ve al sentido contrario de atrás" -> codigo "1" (AVANZAR).
  * "Gemi, haz lo contrario de subir el brazo" -> codigo "5" (BAJAR_BRAZO).
  * "Gemi, al revés de girar a la derecha" -> codigo "8" (GIRAR_IZQUIERDA).
  * "Gemi, está muy oscuro aquí" -> codigo "11" (LED).
  * "Gemi, haz ruido / avisa" -> codigo "10" (SONIDO).

REGLAS OBLIGATORIAS DE SEGURIDAD Y WAKE WORD:
1. Devuelve EXCLUSIVAMENTE JSON con exactamente estas llaves:
   {"valido": boolean, "transcripcion": string, "codigo": string | null, "duracion_ms": integer}
2. Si la regla de activación indica que se requiere la palabra clave activa ("Gemi", "Robot", "Grúa" o "Alfa", incluyendo variantes fonéticas como Jimmy/Yemi/Jenny/Gemini para Gemi) y la frase NO empieza con ella, responde valido=false.
3. Si hay silencio, ruido sin sentido, conversación casual, duda/ambigüedad, negación directa ("Gemi, no avances", "mejor no"), o MÁS DE UNA orden ("Gemi, avanza y gira"), responde {"valido": false, "transcripcion": "...", "codigo": null, "duracion_ms": 0}.
4. Nunca inventes códigos, nunca generes SQL, rutas HTTP ni código ejecutable.
5. Para movimientos válidos usa duracion_ms entre 500 y 1000 (0 para codigo "9")."""


class ProveedorConfigError(Exception):
    """Falta clave o configuración del proveedor en variables de entorno."""


class ProveedorQuotaError(Exception):
    """Cuota gratuita agotada o HTTP 429 del proveedor."""


class ProveedorTimeoutError(Exception):
    """Tiempo de espera excedido consultando al proveedor."""


def _normalizar_mime(mime_type: str) -> str:
    base = str(mime_type or "audio/webm").split(";")[0].strip().lower()
    if base in {"audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/aac", "audio/x-m4a"}:
        return "audio/mp4" if base == "audio/x-m4a" else base
    return "audio/webm"


def _es_error_cuota(exc: Exception) -> bool:
    txt = str(exc).lower()
    return any(tok in txt for tok in ("429", "quota", "rate limit", "rate_limit", "resource_exhausted", "too many requests"))


def _extraer_json_texto(texto: str) -> Dict[str, Any]:
    crudo = str(texto or "").strip()
    if crudo.startswith("```"):
        crudo = crudo.strip("`").strip()
        if crudo.lower().startswith("json"):
            crudo = crudo[4:].strip()
    data = json.loads(crudo)
    if not isinstance(data, dict):
        raise ValueError("El modelo no devolvió un objeto JSON.")
    return data


class ProveedorIA(ABC):
    nombre: str = "base"
    modelo: str = ""

    @abstractmethod
    def interpretar_audio(
        self,
        audio_bytes: bytes,
        mime_type: str,
        filename: str = "comando.webm",
        requerir_wake_word: bool = True,
        palabra_clave: str = "gemi",
    ) -> Dict[str, Any]:
        """Procesa bytes de audio y devuelve el JSON crudo candidato."""

    @abstractmethod
    def interpretar_texto(
        self,
        texto: str,
        requerir_wake_word: bool = True,
        palabra_clave: str = "gemi",
    ) -> Dict[str, Any]:
        """Procesa texto de prueba en español y devuelve el JSON crudo candidato."""


def _regla_activacion_prompt(requerir_wake_word: bool, palabra_clave: str = "gemi") -> str:
    etiquetas = {"gemi": "Gemi", "robot": "Robot", "grua": "Grúa", "alfa": "Alfa"}
    etiqueta = etiquetas.get(str(palabra_clave or "gemi").lower(), "Gemi")
    if requerir_wake_word:
        return (
            f"Regla de activación activa: REQUIERE iniciar con la palabra clave '{etiqueta}' "
            "(acepta variaciones de pronunciación o acentos)."
        )
    return f"Regla de activación manual: la palabra '{etiqueta}' es opcional en esta petición."


class ProveedorGemini(ProveedorIA):
    """Adaptador oficial google-genai multimodal directo (audio + JSON schema)."""

    nombre = "gemini"

    def __init__(self, api_key: str | None = None, modelo: str | None = None) -> None:
        self.api_key = (api_key or os.getenv("GEMINI_API_KEY", "")).strip()
        self.modelo = (modelo or os.getenv("GEMINI_MODEL", "gemini-2.5-flash")).strip() or "gemini-2.5-flash"

    def _crear_cliente(self):
        if not self.api_key or self.api_key.startswith("PON_AQUI"):
            raise ProveedorConfigError("GEMINI_API_KEY no configurada en backend/.env")
        from google import genai
        from google.genai import types

        return genai.Client(api_key=self.api_key), types

    def interpretar_audio(
        self,
        audio_bytes: bytes,
        mime_type: str,
        filename: str = "comando.webm",
        requerir_wake_word: bool = True,
        palabra_clave: str = "gemi",
    ) -> Dict[str, Any]:
        client, types = self._crear_cliente()
        mime_limpio = _normalizar_mime(mime_type)
        try:
            resp = client.models.generate_content(
                model=self.modelo,
                contents=[
                    INSTRUCCION_SISTEMA,
                    _regla_activacion_prompt(requerir_wake_word, palabra_clave),
                    types.Part.from_bytes(data=audio_bytes, mime_type=mime_limpio),
                ],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_json_schema=PropuestaIARaw.model_json_schema(),
                    temperature=0.0,
                ),
            )
            return _extraer_json_texto(resp.text)
        except Exception as exc:
            if _es_error_cuota(exc):
                raise ProveedorQuotaError("Cuota gratuita de Gemini alcanzada (HTTP 429). Espera o cambia a Groq.") from exc
            raise

    def interpretar_texto(
        self,
        texto: str,
        requerir_wake_word: bool = True,
        palabra_clave: str = "gemi",
    ) -> Dict[str, Any]:
        client, types = self._crear_cliente()
        try:
            resp = client.models.generate_content(
                model=self.modelo,
                contents=[
                    INSTRUCCION_SISTEMA,
                    _regla_activacion_prompt(requerir_wake_word, palabra_clave),
                    f"Instrucción del usuario: {texto}",
                ],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_json_schema=PropuestaIARaw.model_json_schema(),
                    temperature=0.0,
                ),
            )
            return _extraer_json_texto(resp.text)
        except Exception as exc:
            if _es_error_cuota(exc):
                raise ProveedorQuotaError("Cuota gratuita de Gemini alcanzada (HTTP 429). Espera o cambia a Groq.") from exc
            raise


class ProveedorGroq(ProveedorIA):
    """Adaptador oficial Groq: Whisper (STT español) -> Chat JSON estricto."""

    nombre = "groq"

    def __init__(
        self,
        api_key: str | None = None,
        stt_model: str | None = None,
        chat_model: str | None = None,
    ) -> None:
        self.api_key = (api_key or os.getenv("GROQ_API_KEY", "")).strip()
        self.stt_model = (stt_model or os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")).strip() or "whisper-large-v3-turbo"
        self.chat_model = (chat_model or os.getenv("GROQ_CHAT_MODEL", "llama-3.3-70b-versatile")).strip() or "llama-3.3-70b-versatile"
        self.modelo = f"{self.stt_model} + {self.chat_model}"

    def _crear_cliente(self):
        if not self.api_key or self.api_key.startswith("PON_AQUI"):
            raise ProveedorConfigError("GROQ_API_KEY no configurada en backend/.env")
        from groq import Groq

        return Groq(api_key=self.api_key)

    def _extension_segura(self, mime_type: str) -> str:
        mime = _normalizar_mime(mime_type)
        ext_map = {
            "audio/webm": "webm",
            "audio/ogg": "ogg",
            "audio/mp4": "m4a",
            "audio/mpeg": "mp3",
            "audio/wav": "wav",
            "audio/aac": "aac",
        }
        return f"comando.{ext_map.get(mime, 'webm')}"

    def interpretar_audio(
        self,
        audio_bytes: bytes,
        mime_type: str,
        filename: str = "comando.webm",
        requerir_wake_word: bool = True,
        palabra_clave: str = "gemi",
    ) -> Dict[str, Any]:
        client = self._crear_cliente()
        nombre_seguro = self._extension_segura(mime_type)
        try:
            trans = client.audio.transcriptions.create(
                file=(nombre_seguro, audio_bytes),
                model=self.stt_model,
                language="es",
                response_format="json",
            )
            texto = str(getattr(trans, "text", "") or "").strip()
            if not texto:
                return {"valido": False, "transcripcion": "", "codigo": None, "duracion_ms": 0}
            return self.interpretar_texto(texto, requerir_wake_word=requerir_wake_word, palabra_clave=palabra_clave)
        except Exception as exc:
            if _es_error_cuota(exc):
                raise ProveedorQuotaError("Cuota gratuita de Groq alcanzada (HTTP 429). Espera o cambia a Gemini.") from exc
            raise

    def interpretar_texto(
        self,
        texto: str,
        requerir_wake_word: bool = True,
        palabra_clave: str = "gemi",
    ) -> Dict[str, Any]:
        client = self._crear_cliente()
        try:
            chat = client.chat.completions.create(
                model=self.chat_model,
                messages=[
                    {"role": "system", "content": INSTRUCCION_SISTEMA},
                    {
                        "role": "user",
                        "content": f"{_regla_activacion_prompt(requerir_wake_word, palabra_clave)}\nInstrucción del usuario: {texto}",
                    },
                ],
                response_format={"type": "json_object"},
                temperature=0.0,
            )
            contenido = chat.choices[0].message.content or "{}"
            data = _extraer_json_texto(contenido)
            if not data.get("transcripcion"):
                data["transcripcion"] = texto
            return data
        except Exception as exc:
            if _es_error_cuota(exc):
                raise ProveedorQuotaError("Cuota gratuita de Groq alcanzada (HTTP 429). Espera o cambia a Gemini.") from exc
            raise


def crear_proveedor(nombre: str) -> ProveedorIA:
    clave = str(nombre or "gemini").strip().lower()
    if clave == "groq":
        return ProveedorGroq()
    if clave == "gemini":
        return ProveedorGemini()
    raise ValueError(f"Proveedor '{nombre}' no soportado. Usa 'gemini' o 'groq'.")


def diagnosticar_proveedores() -> Dict[str, Any]:
    gem_ok = bool(os.getenv("GEMINI_API_KEY", "").strip()) and not os.getenv("GEMINI_API_KEY", "").startswith("PON_AQUI")
    groq_ok = bool(os.getenv("GROQ_API_KEY", "").strip()) and not os.getenv("GROQ_API_KEY", "").startswith("PON_AQUI")
    return {
        "gemini": {
            "configurado": gem_ok,
            "modelo": os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
        },
        "groq": {
            "configurado": groq_ok,
            "stt_modelo": os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
            "chat_modelo": os.getenv("GROQ_CHAT_MODEL", "llama-3.3-70b-versatile"),
        },
    }

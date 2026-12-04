"""
Esquemas Pydantic estrictos y validación determinista del catálogo real
para el servicio auxiliar de control por voz IA (Práctica 5.3).
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Dict, Optional

from pydantic import BaseModel, ConfigDict, Field


CATALOGO_AUTORIZADO: Dict[str, Dict[str, Any]] = {
    "1": {"id_comando": 1, "codigo": "1", "nombre": "AVANZAR", "es_pulso": False},
    "2": {"id_comando": 2, "codigo": "2", "nombre": "RETROCEDER", "es_pulso": False},
    "3": {"id_comando": 3, "codigo": "3", "nombre": "GIRAR_PALANCA_IZQUIERDA", "es_pulso": False},
    "4": {"id_comando": 4, "codigo": "4", "nombre": "GIRAR_PALANCA_DERECHA", "es_pulso": False},
    "5": {"id_comando": 5, "codigo": "5", "nombre": "BAJAR_BRAZO", "es_pulso": True},
    "6": {"id_comando": 6, "codigo": "6", "nombre": "SUBIR_BRAZO", "es_pulso": True},
    "7": {"id_comando": 7, "codigo": "7", "nombre": "GIRAR_DERECHA", "es_pulso": False},
    "8": {"id_comando": 8, "codigo": "8", "nombre": "GIRAR_IZQUIERDA", "es_pulso": False},
    "9": {"id_comando": 9, "codigo": "9", "nombre": "DETENER", "es_pulso": False},
    "10": {"id_comando": 10, "codigo": "10", "nombre": "SONIDO", "es_pulso": True},
    "11": {"id_comando": 11, "codigo": "11", "nombre": "LED", "es_pulso": True},
    "12": {"id_comando": 12, "codigo": "12", "nombre": "DEMO_SOFTWARE", "es_pulso": False},
    "13": {"id_comando": 17, "codigo": "13", "nombre": "giro 90 izq", "es_pulso": True},
    "14": {"id_comando": 18, "codigo": "14", "nombre": "giro 90 der", "es_pulso": True},
    "15": {"id_comando": 19, "codigo": "15", "nombre": "vuelta 360", "es_pulso": True},
}

ALIASES_CODIGO: Dict[str, str] = {
    "AVANZAR": "1",
    "ADELANTE": "1",
    "RETROCEDER": "2",
    "ATRAS": "2",
    "REVERSA": "2",
    "GIRAR_PALANCA_IZQUIERDA": "3",
    "PALANCA_IZQUIERDA": "3",
    "CABINA_IZQUIERDA": "3",
    "GIRAR_PALANCA_DERECHA": "4",
    "PALANCA_DERECHA": "4",
    "CABINA_DERECHA": "4",
    "BAJAR_BRAZO": "5",
    "BAJAR_PALA": "5",
    "SUBIR_BRAZO": "6",
    "SUBIR_PALA": "6",
    "GIRAR_DERECHA": "7",
    "GIRO_DERECHA": "7",
    "GIRAR_IZQUIERDA": "8",
    "GIRO_IZQUIERDA": "8",
    "DETENER": "9",
    "STOP": "9",
    "ALTO": "9",
    "PARAR": "9",
    "SONIDO": "10",
    "CLAXON": "10",
    "BOCINA": "10",
    "LED": "11",
    "LUZ": "11",
    "LUZ_LED": "11",
    "DEMO_SOFTWARE": "12",
    "DEMO": "12",
    "GIRO_90_IZQ": "13",
    "GIRO_90_IZQUIERDA": "13",
    "GIRO_90_DER": "14",
    "GIRO_90_DERECHA": "14",
    "VUELTA_360": "15",
    "GIRO_360": "15",
}

PATRONES_INYECCION = (
    "<script",
    "javascript:",
    "select ",
    "drop ",
    "delete ",
    "insert ",
    "update ",
    "union ",
    "/movimientos",
    "http://",
    "https://",
)

PATRONES_NEGACION = (
    "no avances",
    "no avanzar",
    "no retrocedas",
    "no retroceder",
    "no gires",
    "no girar",
    "no subas",
    "no subir",
    "no bajes",
    "no bajar",
    "no prendas",
    "no enciendas",
    "no toques",
    "no muevas",
    "no hagas",
    "mejor no",
    "nunca",
    "tampoco",
    "olvida eso",
    "olvidalo",
    "no quiero",
)

PATRONES_MULTIORDEN = (
    " y luego ",
    " luego ",
    " despues ",
    " y gira ",
    " y sube ",
    " y baja ",
    " y avanza ",
    " y retrocede ",
    " y prende ",
    " y toca ",
    " y detente",
)


class PropuestaIARaw(BaseModel):
    """Contrato JSON estricto que deben responder Gemini y Groq."""

    model_config = ConfigDict(extra="ignore")

    valido: bool
    transcripcion: str = ""
    codigo: Optional[str] = None
    duracion_ms: int = Field(default=500, ge=0, le=5000)


class RespuestaInterpretacionVoz(BaseModel):
    """Respuesta validada y segura devuelta al frontend por POST /voice/interpret."""

    valido: bool
    transcripcion: str
    codigo: Optional[str] = None
    id_comando: Optional[int] = None
    nombre_comando: Optional[str] = None
    duracion_ms: int = 0
    motivo: str
    proveedor: str
    modelo: str
    latencia_ms: int = 0


WAKE_WORDS_MAP: Dict[str, tuple[str, ...]] = {
    "gemi": (
        "gemi", "gemy", "gemis", "gemini", "geminis", "gema",
        "yemi", "yeimi", "yimi", "yeni", "yenni",
        "jemi", "jimmy", "jimi", "jimmi", "jenny", "jeni", "jamie",
        "hemi", "emi", "demi", "geni", "chemi", "remi", "kemi", "quemi", "semi",
    ),
    "robot": ("robot", "robbot", "robor", "roboc"),
    "grua": ("grua", "gruas", "gruba"),
    "alfa": ("alfa", "alpha"),
}

ETIQUETAS_WAKE_WORD: Dict[str, str] = {
    "gemi": "Gemi",
    "robot": "Robot",
    "grua": "Grúa",
    "alfa": "Alfa",
}


def normalizar_texto_es(texto: str) -> str:
    """Normaliza tildes y espacios para validaciones deterministas en español."""
    limpio = unicodedata.normalize("NFD", str(texto or ""))
    sin_acentos = "".join(c for c in limpio if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", sin_acentos.lower()).strip()


def extraer_orden_wake_word(texto_norm: str, palabra_clave: str = "gemi") -> tuple[bool, str]:
    """Detecta la palabra de activación elegida (y variantes fonéticas multi-voz) al inicio."""
    clave = normalizar_texto_es(palabra_clave) or "gemi"
    if clave not in WAKE_WORDS_MAP:
        clave = "gemi"
    variantes = WAKE_WORDS_MAP[clave]
    alternativas = "|".join(re.escape(v) for v in variantes)
    extra_fuzzy = r"|[gjyhc]e[mn]i[sx]?|ji[mn]{1,2}[iy]" if clave == "gemi" else ""
    patron = re.compile(
        rf"^(?:(?:oye|hey|hola|ok|okay|a ver|eh|bueno|por favor)\s+)*(?:{alternativas}{extra_fuzzy})\b[\s,:;.-]*(.*)$"
    )
    match = patron.match(texto_norm)
    if not match:
        return False, texto_norm
    return True, match.group(1).strip()


def normalizar_codigo_catalogo(codigo_raw: Any) -> Optional[str]:
    """Convierte el código o alias devuelto por la IA a la clave real '1'..'15' o None."""
    if codigo_raw is None or isinstance(codigo_raw, bool):
        return None
    texto = str(codigo_raw).strip()
    if texto in CATALOGO_AUTORIZADO:
        return texto
    clave = re.sub(r"[\s-]+", "_", normalizar_texto_es(texto)).upper()
    if clave in ALIASES_CODIGO:
        return ALIASES_CODIGO[clave]
    return None


def _respuesta_rechazada(
    transcripcion: str,
    motivo: str,
    proveedor: str,
    modelo: str,
    latencia_ms: int,
) -> RespuestaInterpretacionVoz:
    return RespuestaInterpretacionVoz(
        valido=False,
        transcripcion=transcripcion.strip()[:220],
        codigo=None,
        id_comando=None,
        nombre_comando=None,
        duracion_ms=0,
        motivo=motivo,
        proveedor=proveedor,
        modelo=modelo,
        latencia_ms=max(0, int(latencia_ms)),
    )


def validar_y_normalizar_propuesta(
    raw_dict: Dict[str, Any],
    proveedor: str,
    modelo: str,
    latencia_ms: int,
    texto_respaldo: Optional[str] = None,
    requerir_wake_word: bool = False,
    palabra_clave: str = "gemi",
) -> RespuestaInterpretacionVoz:
    """
    Valida estrictamente la salida JSON del proveedor IA antes de entregarla al cliente.
    Rechaza negaciones, múltiples instrucciones, código/SQL y códigos fuera de catálogo.
    Si requerir_wake_word es True, exige iniciar con la palabra clave activa (Gemi, Robot, Grúa o Alfa).
    """
    if not isinstance(raw_dict, dict):
        return _respuesta_rechazada("", "La respuesta de IA no es un objeto JSON válido.", proveedor, modelo, latencia_ms)

    valido_raw = raw_dict.get("valido")
    if not isinstance(valido_raw, bool):
        return _respuesta_rechazada("", "El campo 'valido' debe ser booleano.", proveedor, modelo, latencia_ms)

    transcripcion = str(raw_dict.get("transcripcion") or texto_respaldo or "").strip()
    dur_raw = raw_dict.get("duracion_ms", 500)
    if isinstance(dur_raw, bool) or not isinstance(dur_raw, (int, float)):
        return _respuesta_rechazada(transcripcion, "Duración inválida devuelta por IA.", proveedor, modelo, latencia_ms)

    duracion_int = int(dur_raw)
    if duracion_int < 0 or duracion_int > 5000:
        return _respuesta_rechazada(
            transcripcion,
            f"Duración fuera de rango permitido ({duracion_int} ms).",
            proveedor,
            modelo,
            latencia_ms,
        )

    norm_txt = normalizar_texto_es(transcripcion)
    if not norm_txt:
        return _respuesta_rechazada("", "No se detectó voz o instrucción clara.", proveedor, modelo, latencia_ms)

    clave_wake = normalizar_texto_es(palabra_clave) or "gemi"
    etiqueta_wake = ETIQUETAS_WAKE_WORD.get(clave_wake, "Gemi")
    tiene_wake, accion_txt = extraer_orden_wake_word(norm_txt, clave_wake)
    if requerir_wake_word and not tiene_wake:
        return _respuesta_rechazada(
            transcripcion,
            f"Se requiere iniciar con la palabra clave '{etiqueta_wake}' (ejemplo: '{etiqueta_wake}, avanza').",
            proveedor,
            modelo,
            latencia_ms,
        )

    if tiene_wake and not accion_txt:
        return _respuesta_rechazada(
            transcripcion,
            f"Escuché '{etiqueta_wake}', pero faltó indicar la acción (ejemplo: '{etiqueta_wake}, retrocede').",
            proveedor,
            modelo,
            latencia_ms,
        )

    txt_evaluar = accion_txt if tiene_wake else norm_txt
    if any(p in txt_evaluar for p in PATRONES_INYECCION):
        return _respuesta_rechazada(
            transcripcion,
            "Texto rechazado por contener patrones ajenos a comandos de control.",
            proveedor,
            modelo,
            latencia_ms,
        )

    if any(neg in txt_evaluar for neg in PATRONES_NEGACION):
        return _respuesta_rechazada(
            transcripcion,
            "Orden negada detectada: por seguridad no se propone movimiento.",
            proveedor,
            modelo,
            latencia_ms,
        )

    padded_txt = f" {txt_evaluar} "
    if any(sep in padded_txt for sep in PATRONES_MULTIORDEN):
        return _respuesta_rechazada(
            transcripcion,
            "Se detectaron múltiples instrucciones en una sola frase; pronuncia un movimiento a la vez.",
            proveedor,
            modelo,
            latencia_ms,
        )

    if not valido_raw:
        return _respuesta_rechazada(
            transcripcion,
            "La instrucción no corresponde de forma clara a un comando válido.",
            proveedor,
            modelo,
            latencia_ms,
        )

    codigo_norm = normalizar_codigo_catalogo(raw_dict.get("codigo"))
    if not codigo_norm:
        return _respuesta_rechazada(
            transcripcion,
            f"Código '{raw_dict.get('codigo')}' fuera del catálogo autorizado.",
            proveedor,
            modelo,
            latencia_ms,
        )

    cmd = CATALOGO_AUTORIZADO[codigo_norm]
    if codigo_norm == "9":
        duracion_segura = 0
    else:
        duracion_segura = max(500, min(1000, duracion_int if duracion_int > 0 else 750))

    return RespuestaInterpretacionVoz(
        valido=True,
        transcripcion=transcripcion[:220],
        codigo=codigo_norm,
        id_comando=int(cmd["id_comando"]),
        nombre_comando=str(cmd["nombre"]),
        duracion_ms=duracion_segura,
        motivo=f"Propuesta válida: {cmd['nombre']} (cód {codigo_norm})",
        proveedor=proveedor,
        modelo=modelo,
        latencia_ms=max(0, int(latencia_ms)),
    )

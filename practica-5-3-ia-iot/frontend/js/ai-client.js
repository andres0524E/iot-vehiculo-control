/**
 * Cliente HTTP del Servicio Auxiliar de Voz IA y Validación Estricta de JSON (Práctica 5.3).
 *
 * Responsabilidad única:
 * - Validar de forma pura y determinista la salida JSON de IA contra el catálogo autorizado.
 * - Proveer un intérprete local de prueba (solo para Modo Local sin servidor IA remoto).
 * - Consultar GET /voice/health y POST /voice/interpret con Fetch + FormData + AbortController.
 */
import { config } from "./config.js";

const ALIAS_A_CODIGO = {
  AVANZAR: "1",
  ADELANTE: "1",
  RETROCEDER: "2",
  ATRAS: "2",
  REVERSA: "2",
  GIRAR_PALANCA_IZQUIERDA: "3",
  PALANCA_IZQUIERDA: "3",
  CABINA_IZQUIERDA: "3",
  GIRAR_PALANCA_DERECHA: "4",
  PALANCA_DERECHA: "4",
  CABINA_DERECHA: "4",
  BAJAR_BRAZO: "5",
  BAJAR_PALA: "5",
  SUBIR_BRAZO: "6",
  SUBIR_PALA: "6",
  GIRAR_DERECHA: "7",
  GIRO_DERECHA: "7",
  GIRAR_IZQUIERDA: "8",
  GIRO_IZQUIERDA: "8",
  DETENER: "9",
  STOP: "9",
  ALTO: "9",
  PARAR: "9",
  SONIDO: "10",
  CLAXON: "10",
  BOCINA: "10",
  LED: "11",
  LUZ: "11",
  LUZ_LED: "11",
  DEMO_SOFTWARE: "12",
  DEMO: "12",
  GIRO_90_IZQ: "13",
  GIRO_90_IZQUIERDA: "13",
  GIRO_90_DER: "14",
  GIRO_90_DERECHA: "14",
  VUELTA_360: "15",
  GIRO_360: "15"
};

const PATRONES_INYECCION = [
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
  "https://"
];

const PATRONES_NEGACION = [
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
  "no quiero"
];

const PATRONES_MULTIORDEN = [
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
  " y detente"
];

export function normalizar_texto_es(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function resolver_codigo_catalogo(codigo_raw, catalogo = config.catalogo_respaldo) {
  if (codigo_raw === null || codigo_raw === undefined || typeof codigo_raw === "boolean") {
    return null;
  }
  const lista = Array.isArray(catalogo) && catalogo.length > 0 ? catalogo : config.catalogo_respaldo;
  const texto = String(codigo_raw).trim();
  const por_codigo = lista.find((c) => String(c.codigo) === texto && Boolean(c.activo ?? 1));
  if (por_codigo) return String(por_codigo.codigo);

  const clave = normalizar_texto_es(texto).replace(/[\s-]+/g, "_").toUpperCase();
  const mapped = ALIAS_A_CODIGO[clave];
  if (mapped) {
    const activo = lista.find((c) => String(c.codigo) === mapped && Boolean(c.activo ?? 1));
    if (activo) return String(activo.codigo);
  }
  return null;
}

function rechazo(transcripcion, motivo, extras = {}) {
  return {
    valido: false,
    transcripcion: String(transcripcion || "").trim().slice(0, 220),
    codigo: null,
    id_comando: null,
    nombre_comando: null,
    duracion_ms: 0,
    motivo,
    proveedor: extras.proveedor || "desconocido",
    modelo: extras.modelo || "",
    latencia_ms: Number(extras.latencia_ms) || 0,
    fuente: extras.fuente || "ia_remota"
  };
}

/**
 * Valida de forma pura el JSON candidato recibido desde el backend IA o simulador.
 * Nunca permite ejecución directa, negaciones, órdenes múltiples ni duración fuera de rango.
 */
export function validar_propuesta_ia(
  raw_json,
  catalogo = config.catalogo_respaldo,
  limites = config.control_seguro
) {
  if (!raw_json || typeof raw_json !== "object" || Array.isArray(raw_json)) {
    return rechazo("", "La respuesta JSON de IA tiene un formato inválido.");
  }

  const extras = {
    proveedor: String(raw_json.proveedor || "ia"),
    modelo: String(raw_json.modelo || ""),
    latencia_ms: Number(raw_json.latencia_ms) || 0,
    fuente: String(raw_json.fuente || "ia_remota")
  };

  if (typeof raw_json.valido !== "boolean") {
    return rechazo(raw_json.transcripcion, "El campo 'valido' debe ser booleano.", extras);
  }

  const transcripcion = String(raw_json.transcripcion || "").trim();
  const dur_raw = raw_json.duracion_ms ?? 500;
  if (typeof dur_raw !== "number" || !Number.isFinite(dur_raw)) {
    return rechazo(transcripcion, "El campo 'duracion_ms' debe ser numérico.", extras);
  }
  const dur_int = Math.trunc(dur_raw);
  if (dur_int < 0 || dur_int > 5000) {
    return rechazo(transcripcion, `Duración rechazada (${dur_int} ms fuera de 0..5000 ms).`, extras);
  }

  const norm = normalizar_texto_es(transcripcion);
  if (!norm) {
    return rechazo("", "No se reconoció una instrucción verbal clara.", extras);
  }

  if (PATRONES_INYECCION.some((p) => norm.includes(p))) {
    return rechazo(transcripcion, "Instrucción rechazada por contener texto ajeno al catálogo.", extras);
  }

  if (PATRONES_NEGACION.some((neg) => norm.includes(neg))) {
    return rechazo(transcripcion, "Orden negada detectada: rechazada por seguridad.", extras);
  }

  const padded = ` ${norm} `;
  if (PATRONES_MULTIORDEN.some((sep) => padded.includes(sep))) {
    return rechazo(transcripcion, "Se detectaron múltiples instrucciones en una frase; di solo una.", extras);
  }

  if (!raw_json.valido) {
    return rechazo(transcripcion, String(raw_json.motivo || "La IA determinó que la orden no es válida."), extras);
  }

  const lista = Array.isArray(catalogo) && catalogo.length > 0 ? catalogo : config.catalogo_respaldo;
  const codigo_norm = resolver_codigo_catalogo(raw_json.codigo, lista);
  if (!codigo_norm) {
    return rechazo(transcripcion, `Código '${raw_json.codigo}' no pertenece al catálogo activo.`, extras);
  }

  const cmd = lista.find((c) => String(c.codigo) === codigo_norm);
  const d_min = Number(limites?.duracion_min_ms) || 500;
  const d_max = Number(limites?.duracion_max_ms) || 1000;
  const duracion_segura =
    codigo_norm === "9" ? 0 : Math.max(d_min, Math.min(d_max, dur_int > 0 ? dur_int : d_min));

  return {
    valido: true,
    transcripcion: transcripcion.slice(0, 220),
    codigo: codigo_norm,
    id_comando: Number(cmd.id_comando),
    nombre_comando: String(cmd.nombre),
    duracion_ms: duracion_segura,
    motivo: String(raw_json.motivo || `Propuesta válida: ${cmd.nombre} (cód ${codigo_norm})`),
    proveedor: extras.proveedor,
    modelo: extras.modelo,
    latencia_ms: extras.latencia_ms,
    fuente: extras.fuente
  };
}

/**
 * Intérprete local determinista exclusivo para Modo Local / pruebas sin servidor IA remoto.
 */
export function interpretar_texto_local(texto, catalogo = config.catalogo_respaldo) {
  const original = String(texto || "").trim();
  const norm = normalizar_texto_es(original);

  if (!norm) {
    return validar_propuesta_ia(
      { valido: false, transcripcion: original, codigo: null, duracion_ms: 0, proveedor: "local", modelo: "simulador-local", fuente: "simulacion_local" },
      catalogo
    );
  }

  const padded = ` ${norm} `;
  if (PATRONES_NEGACION.some((n) => norm.includes(n)) || PATRONES_MULTIORDEN.some((s) => padded.includes(s))) {
    return validar_propuesta_ia(
      { valido: false, transcripcion: original, codigo: null, duracion_ms: 0, proveedor: "local", modelo: "simulador-local", fuente: "simulacion_local" },
      catalogo
    );
  }

  const reglas = [
    { codigo: "13", pat: /(90|noventa).*(izquierda|izq)|(izquierda|izq).*(90|noventa)/ },
    { codigo: "14", pat: /(90|noventa).*(derecha|der)|(derecha|der).*(90|noventa)/ },
    { codigo: "15", pat: /(360|trescientos sesenta|vuelta completa)/ },
    { codigo: "9", pat: /^(alto|para|parar|detente|detener|stop|detener todo)$|\b(alto|detente|detener|para todo|stop)\b/ },
    { codigo: "6", pat: /\b(sube|subir|levanta|levantar|alza)\b.*\b(brazo|pala|cucharon)\b/ },
    { codigo: "5", pat: /\b(baja|bajar|desciende)\b.*\b(brazo|pala|cucharon)\b/ },
    { codigo: "3", pat: /\b(palanca|cabina|torreta)\b.*\b(izquierda|izq)\b|\b(izquierda|izq)\b.*\b(palanca|cabina)\b/ },
    { codigo: "4", pat: /\b(palanca|cabina|torreta)\b.*\b(derecha|der)\b|\b(derecha|der)\b.*\b(palanca|cabina)\b/ },
    { codigo: "8", pat: /\b(gira|girar|dobla|vuelta)\b.*\b(izquierda|izq)\b|^izquierda$/ },
    { codigo: "7", pat: /\b(gira|girar|dobla|vuelta)\b.*\b(derecha|der)\b|^derecha$/ },
    { codigo: "1", pat: /\b(avanza|avanzar|adelante)\b/ },
    { codigo: "2", pat: /\b(retrocede|retroceder|atras|reversa)\b/ },
    { codigo: "11", pat: /\b(luz|luces|led|foco|ilumina)\b/ },
    { codigo: "10", pat: /\b(sonido|claxon|bocina|pita|toca)\b/ },
    { codigo: "12", pat: /\b(demo|rutina|secuencia)\b/ }
  ];

  const coincidencia = reglas.find((r) => r.pat.test(norm));
  if (!coincidencia) {
    return validar_propuesta_ia(
      {
        valido: false,
        transcripcion: original,
        codigo: null,
        duracion_ms: 0,
        motivo: "Instrucción ambigua o no reconocida en Modo Local.",
        proveedor: "local",
        modelo: "simulador-local",
        fuente: "simulacion_local"
      },
      catalogo
    );
  }

  return validar_propuesta_ia(
    {
      valido: true,
      transcripcion: original,
      codigo: coincidencia.codigo,
      duracion_ms: coincidencia.codigo === "9" ? 0 : 750,
      proveedor: "local",
      modelo: "simulador-local",
      latencia_ms: 2,
      fuente: "simulacion_local"
    },
    catalogo
  );
}

export class AiClient {
  constructor(base_url = config.voice_api_base_url) {
    this.base_url = String(base_url || config.voice_api_base_url).replace(/\/+$/, "");
    this.timeout_ms = Number(config.ai_timeout_ms) || 16000;
    this._fn_get_auth_headers = null;
  }

  establecer_url_base(url) {
    const limpio = String(url || "").trim().replace(/\/+$/, "");
    if (limpio) {
      this.base_url = limpio;
    }
  }

  establecer_proveedor_auth(fn_headers) {
    this._fn_get_auth_headers = typeof fn_headers === "function" ? fn_headers : null;
  }

  _headers_auth() {
    return this._fn_get_auth_headers ? this._fn_get_auth_headers() || {} : {};
  }

  async verificar_salud(timeout_ms = 5000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout_ms);
    try {
      const resp = await fetch(`${this.base_url}${config.endpoints.voice_health}`, {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json", ...this._headers_auth() },
        signal: controller.signal
      });
      if (!resp.ok) {
        const err = new Error(`Servicio IA respondió HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      return await resp.json();
    } catch (err) {
      if (err.name === "AbortError") {
        const t = new Error("Timeout consultando /voice/health");
        t.status = 408;
        throw t;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async interpretar_audio({ blob, mime_type = "audio/webm", duracion_s = 1.0, proveedor = "gemini" }) {
    const fd = new FormData();
    const ext = mime_type.includes("mp4") ? "m4a" : mime_type.includes("ogg") ? "ogg" : mime_type.includes("wav") ? "wav" : "webm";
    fd.append("audio", blob, `voz.${ext}`);
    fd.append("proveedor", String(proveedor || "gemini"));
    fd.append("duracion_s", String(duracion_s || 1.0));
    return await this._post_interpret(fd);
  }

  async interpretar_texto({ texto, proveedor = "gemini" }) {
    const fd = new FormData();
    fd.append("texto_prueba", String(texto || "").trim());
    fd.append("proveedor", String(proveedor || "gemini"));
    return await this._post_interpret(fd);
  }

  async _post_interpret(form_data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout_ms);
    const inicio = performance.now();

    try {
      const resp = await fetch(`${this.base_url}${config.endpoints.voice_interpret}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          ...this._headers_auth()
        },
        body: form_data,
        signal: controller.signal
      });

      const data = await resp.json().catch(() => ({}));
      const latencia_ms = Math.round(performance.now() - inicio);

      if (!resp.ok) {
        const detail = data?.detail ? String(data.detail) : `Error IA HTTP ${resp.status}`;
        const err = new Error(detail);
        err.status = resp.status;
        err.es_cuota = resp.status === 429;
        throw err;
      }

      return {
        ...data,
        latencia_ms: Number(data.latencia_ms) || latencia_ms,
        fuente: "ia_remota"
      };
    } catch (err) {
      if (err.name === "AbortError") {
        const t = new Error("Tiempo de espera agotado al consultar el proveedor IA.");
        t.status = 504;
        t.es_timeout = true;
        throw t;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

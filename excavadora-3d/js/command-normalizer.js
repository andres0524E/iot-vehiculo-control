/**
 * Normaliza eventos provenientes de AWS WSS, BroadcastChannel y controles locales
 * hacia un formato único para la cinemática 3D. Sin dependencias de DOM ni Three.js.
 */
import { twin_config } from "./twin-config.js";

const MAPA_POR_CODIGO = new Map(
  twin_config.catalogo_comandos.map((cmd) => [Number(cmd.codigo), cmd])
);

function normalizar_texto(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function obtener_catalogo_por_codigo(codigo) {
  const num = Number(codigo);
  return MAPA_POR_CODIGO.get(num) || null;
}

export function clasificar_origen(origen, evento = "") {
  const ev = String(evento || "").toLowerCase().trim();
  const txt = normalizar_texto(origen);

  if (ev.startsWith("demo_") || ev.startsWith("demo ") || txt.includes("demo")) {
    return { id: "demo", etiqueta: "Demo", color: "demo" };
  }
  if (txt.includes("voz") || txt.includes("voice") || txt.includes("ia-5.3")) {
    return { id: "voz", etiqueta: "Voz IA", color: "voz" };
  }
  if (txt.includes("sensor") || txt.includes("5.2")) {
    return { id: "sensor", etiqueta: "Sensores", color: "sensor" };
  }
  if (txt.includes("gesto") || txt.includes("cv") || txt.includes("5.1")) {
    return { id: "gestos", etiqueta: "Gestos", color: "gestos" };
  }
  if (txt.includes("local-3d") || txt.includes("teclado") || txt.includes("3d-local")) {
    return { id: "local3d", etiqueta: "Prueba 3D", color: "local" };
  }
  if (txt.includes("3d-twin")) {
    return { id: "twin", etiqueta: "Vista 3D", color: "local" };
  }
  if (txt.includes("control") || txt.includes("joystick") || txt.includes("web-control")) {
    return { id: "control", etiqueta: "Control", color: "control" };
  }
  return {
    id: "remoto",
    etiqueta: String(origen || "").trim() || "AWS WSS",
    color: "remoto"
  };
}

export function resolver_codigo_desde_texto(nombre) {
  const t = normalizar_texto(nombre);
  if (!t) return null;

  if (t.includes("360") || t.includes("vuelta completa")) return 15;
  if (t.includes("90") && (t.includes("izq") || t.includes("left"))) return 13;
  if (t.includes("90") && (t.includes("der") || t.includes("right"))) return 14;
  if (t.includes("palanca") && (t.includes("izq") || t.includes("left"))) return 3;
  if (t.includes("palanca") && (t.includes("der") || t.includes("right"))) return 4;
  if (t.includes("subir") || t.includes("elevar") || t.includes("levantar")) return 6;
  if (t.includes("bajar") || t.includes("descender")) return 5;
  if (t.includes("avanz") || t.includes("adelante") || t === "frente") return 1;
  if (t.includes("retroced") || t.includes("atras") || t.includes("reversa")) return 2;
  if (t.includes("izquierd") || t === "girar izq") return 8;
  if (t.includes("derech") || t === "girar der") return 7;
  if (t.includes("deten") || t.includes("parar") || t.includes("stop") || t.includes("alto")) return 9;
  if (t.includes("sonid") || t.includes("claxon") || t.includes("bocina")) return 10;
  if (t.includes("led") || t.includes("luz") || t.includes("faro")) return 11;
  if (t.includes("demo")) return 12;

  return null;
}

export function normalizar_comando_directo({
  codigo = null,
  comando = "",
  id_comando = null,
  origen = "",
  evento = "",
  duracion_ms = null,
  id_historial = null,
  es_estado_inicial = false,
  es_demo_paso = false,
  es_fin_demo = false,
  nombre_demo = "",
  paso_actual = null,
  total_pasos = null,
  timestamp = null
} = {}) {
  let cod_num = codigo !== null && codigo !== undefined && String(codigo).trim() !== ""
    ? Number(codigo)
    : null;

  if (!Number.isFinite(cod_num)) {
    cod_num = resolver_codigo_desde_texto(comando);
  }
  if (!Number.isFinite(cod_num)) {
    return null;
  }

  const ref = obtener_catalogo_por_codigo(cod_num);
  const fuente = clasificar_origen(origen, evento);

  return {
    tipo: "comando",
    codigo: cod_num,
    id_comando: id_comando !== null && id_comando !== undefined ? Number(id_comando) : ref?.id_comando ?? null,
    nombre: String(comando || ref?.nombre || `MOVIMIENTO_${cod_num}`),
    etiqueta: ref?.etiqueta || String(comando || `Movimiento ${cod_num}`),
    origen_raw: String(origen || ""),
    fuente,
    duracion_ms: duracion_ms !== null && duracion_ms !== undefined ? Number(duracion_ms) : null,
    id_historial: id_historial !== null && id_historial !== undefined ? Number(id_historial) : null,
    es_estado_inicial: Boolean(es_estado_inicial),
    es_demo_paso: Boolean(es_demo_paso),
    es_fin_demo: Boolean(es_fin_demo),
    nombre_demo: String(nombre_demo || ""),
    paso_actual: paso_actual !== null && paso_actual !== undefined ? Number(paso_actual) : null,
    total_pasos: total_pasos !== null && total_pasos !== undefined ? Number(total_pasos) : null,
    timestamp: timestamp || new Date().toISOString()
  };
}

export function normalizar_evento_ws(payload) {
  if (!payload || typeof payload !== "object") return null;

  const ev = String(payload.evento || "").toLowerCase().trim();
  if (!ev) return null;

  if (ev === "pong") {
    return { tipo: "meta", evento: "pong", timestamp: payload.timestamp || new Date().toISOString() };
  }

  if (ev === "estado_inicial") {
    const est = payload.estado && typeof payload.estado === "object" ? payload.estado : {};
    return normalizar_comando_directo({
      codigo: est.codigo,
      comando: est.comando,
      id_comando: est.id_comando,
      origen: est.origen || "Amazon RDS",
      evento: ev,
      es_estado_inicial: true,
      timestamp: est.fecha_actualizacion || payload.timestamp
    });
  }

  if (ev === "movimiento_individual") {
    const d = payload.datos && typeof payload.datos === "object" ? payload.datos : {};
    return normalizar_comando_directo({
      codigo: d.codigo ?? payload.codigo,
      comando: d.comando ?? payload.comando,
      id_comando: d.id_comando ?? payload.id_comando,
      origen: d.origen ?? payload.origen ?? "AWS WSS",
      evento: ev,
      id_historial: d.id_historial ?? null,
      timestamp: d.fecha_hora || payload.timestamp
    });
  }

  if (ev === "demo_movimiento") {
    const d = payload.datos && typeof payload.datos === "object" ? payload.datos : {};
    return normalizar_comando_directo({
      codigo: d.codigo ?? payload.codigo,
      comando: d.comando ?? payload.comando,
      id_comando: d.id_comando ?? payload.id_comando,
      origen: `Demo: ${d.nombre_demo || payload.nombre_demo || "Secuencia"}`,
      evento: ev,
      duracion_ms: d.duracion_ms ?? null,
      es_demo_paso: true,
      nombre_demo: d.nombre_demo || payload.nombre_demo || "",
      paso_actual: d.paso_actual ?? payload.paso_actual ?? null,
      total_pasos: d.total_pasos ?? payload.total_pasos ?? null,
      timestamp: payload.timestamp
    });
  }

  if (ev === "demo_fin" || ev === "demo_cancelada" || ev === "demo_error") {
    const d = payload.datos && typeof payload.datos === "object" ? payload.datos : {};
    return normalizar_comando_directo({
      codigo: 9,
      comando: "DETENER",
      origen: `Demo (${ev.replace("demo_", "")})`,
      evento: ev,
      es_fin_demo: true,
      nombre_demo: d.nombre_demo || payload.nombre_demo || "",
      timestamp: payload.timestamp
    });
  }

  if (ev === "demo_inicio" || ev === "demo_pausa") {
    const d = payload.datos && typeof payload.datos === "object" ? payload.datos : {};
    return {
      tipo: "meta",
      evento: ev,
      nombre_demo: String(d.nombre_demo || payload.nombre_demo || "Secuencia demo"),
      total_pasos: d.total_pasos ?? payload.total_pasos ?? null,
      timestamp: payload.timestamp || new Date().toISOString()
    };
  }

  return null;
}

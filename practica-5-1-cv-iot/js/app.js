/**
 * Punto de Entrada y Coordinador Principal de la Aplicación 5.1 Visión por Computadora para IoT.
 *
 * Responsabilidad única:
 * - Conectar los módulos desacoplados: CameraManager, HandTracker, GestureEngine,
 *   CommandController, ApiClient, WsClient y UiManager.
 * - Supervisar salud de API AWS y diagnóstico de Amazon RDS sin parpadeos.
 * - Desarmar automáticamente y solicitar DETENER si se cierra la cámara, se oculta la pestaña
 *   (`visibilitychange`), se pierde la conexión WSS o se presiona Barra Espaciadora / botón DETENER.
 * - Permitir tanto detección real con cámara MediaPipe como inyección de landmarks sintéticos
 *   para pruebas unitarias/funcionales deterministas (Puntos 11.2 y 12.1–12.4).
 */
import { config } from "./config.js";
import { ApiClient } from "./api-client.js";
import { WsClient } from "./ws-client.js";
import { UiManager } from "./ui.js";
import { CameraManager } from "./camera.js";
import { HandTracker } from "./hand-tracker.js";
import {
  evaluar_fotograma_bimanual,
  calibrar_manos_neutrales,
  generar_landmarks_sinteticos
} from "./gesture-engine.js";
import { CommandController } from "./command-controller.js";
import { ejecutar_pruebas_unitarias_geometria } from "../tests/gesture-engine.test.js";

const api = new ApiClient();
const ui = new UiManager();

let api_en_linea = false;
let rds_confirmado = false;
let fallos_consecutivos_api = 0;

let ultimas_manos_detectadas = [];
let calibracion_actual = null;
const gestos_previos_por_mano = { Left: null, Right: null };
let timer_simulacion_sintetica = null;

function actualizar_rds_autentico(disponible, es_error_db = false) {
  if (es_error_db) {
    rds_confirmado = false;
    ui.actualizar_indicador_rds("offline", "Error SP / RDS");
    return;
  }
  if (disponible) {
    rds_confirmado = true;
    ui.actualizar_indicador_rds("online", "Disponible (SP Verificado)");
    return;
  }
  if (!api_en_linea) {
    rds_confirmado = false;
    ui.actualizar_indicador_rds("neutral", "Sin verificar (API Caída)");
  } else if (!rds_confirmado) {
    ui.actualizar_indicador_rds("neutral", "Sin verificar");
  }
}

const cmd_controller = new CommandController(api, {
  on_estado_sistema: (estado, detalle, flags) => {
    ui.actualizar_estado_sistema(estado, detalle, flags);
  },
  on_progreso_estabilidad: (pct, simbolo) => {
    ui.actualizar_progreso_estabilidad(pct, simbolo);
  },
  on_solicitud_comando: (info) => {
    ui.mostrar_comando_solicitado(info);
  },
  on_aceptacion_http: (info) => {
    ui.mostrar_aceptacion_http(info);
  },
  on_log: (tipo, msg) => {
    ui.registrar_consola(tipo, msg);
  },
  on_rds_confirmado: (ok, es_err_db = false) => {
    actualizar_rds_autentico(ok, es_err_db);
  }
});

const ws_client = new WsClient({
  on_status_change: (estado, texto) => {
    ui.actualizar_indicador_ws(estado, texto);
    cmd_controller.establecer_disponibilidad_red({ ws: estado === "online" });
  },
  on_event_received: (payload) => {
    ui.mostrar_evento_wss(payload);
    const ev = payload.evento || "mensaje";
    const datos = payload.datos || {};
    if (ev === "estado_inicial") {
      ui.registrar_consola(
        "WSS",
        `Evento estado_inicial recibido para vehículo #${payload.id_vehiculo ?? config.id_vehiculo}`
      );
    } else if (ev === "movimiento_individual") {
      ui.registrar_consola(
        "WSS",
        `Evento WSS confirmado: ${datos.comando || payload.comando} (cód ${datos.codigo ?? payload.codigo}, id_historial=${datos.id_historial ?? "N/A"})`
      );
    } else {
      ui.registrar_consola("WSS", `Evento WSS '${ev}' recibido`);
    }
  },
  on_unexpected_disconnect: (motivo) => {
    ui.registrar_consola("WARN", `${motivo} -> Desarmando envío remoto por seguridad`);
    cmd_controller.desarmar_por_fallo(motivo, true);
  }
});

const video_el = document.getElementById("cv-video");
const canvas_el = document.getElementById("cv-canvas");

const camera = new CameraManager(video_el, canvas_el, (estado, texto) => {
  ui.actualizar_indicador_camara(estado, texto);
  const overlay = document.getElementById("camera-placeholder");
  if (overlay) {
    overlay.classList.toggle("d-none", estado === "active");
  }
});

const tracker = new HandTracker(camera, {
  on_modelo_estado: (estado, texto) => {
    ui.actualizar_estado_modelo(estado, texto);
    ui.registrar_consola(estado === "error" ? "ERROR" : "CV", texto);
  },
  on_resultados: (manos_normalizadas, fps) => {
    ui.actualizar_fps(fps);
    procesar_manos_en_pipeline(manos_normalizadas);
  }
});

function procesar_manos_en_pipeline(manos_normalizadas) {
  ultimas_manos_detectadas = Array.isArray(manos_normalizadas) ? manos_normalizadas : [];

  const evaluacion = evaluar_fotograma_bimanual(ultimas_manos_detectadas, {
    geometria: config.geometria,
    calibracion: calibracion_actual,
    mapa_gestos: config.mapa_gestos,
    gestos_previos_por_mano
  });

  gestos_previos_por_mano.Left = evaluacion.manos?.Left?.simbolo || null;
  gestos_previos_por_mano.Right = evaluacion.manos?.Right?.simbolo || null;

  ui.actualizar_telemetria_manos(evaluacion);
  cmd_controller.actualizar(evaluacion, performance.now());
}

// ============================================================================
// Salud de API AWS y Carga de Catálogo Real desde Amazon RDS
// ============================================================================
async function comprobar_conectividad_aws(silencioso = true) {
  if (!silencioso || !api_en_linea) {
    ui.actualizar_indicador_api("connecting", "Comprobando");
  }

  try {
    const salud = await api.verificar_salud_api(5000);
    fallos_consecutivos_api = 0;

    if (!api_en_linea || !silencioso) {
      api_en_linea = true;
      ui.actualizar_indicador_api("online", "Disponible");
    }

    if (salud?.rds_conectada === true) {
      actualizar_rds_autentico(true, false);
    } else if (rds_confirmado) {
      ui.actualizar_indicador_rds("online", "Disponible (SP Verificado)");
    }

    cmd_controller.establecer_disponibilidad_red({ api: true });
  } catch (_err) {
    fallos_consecutivos_api += 1;
    if (!silencioso || fallos_consecutivos_api >= 2) {
      api_en_linea = false;
      rds_confirmado = false;
      ui.actualizar_indicador_api("offline", "No disponible");
      ui.actualizar_indicador_rds("neutral", "Sin verificar (API Caída)");
      cmd_controller.establecer_disponibilidad_red({ api: false });
    }
  }
}

async function cargar_datos_iniciales() {
  ui.renderizar_tabla_leyenda_gestos(config.catalogo_respaldo);
  await comprobar_conectividad_aws(false);

  try {
    const [vehiculo, comandos] = await Promise.all([
      api.obtener_vehiculo(config.id_vehiculo),
      api.obtener_comandos(config.id_vehiculo)
    ]);

    actualizar_rds_autentico(true, false);
    ui.actualizar_datos_vehiculo(vehiculo);

    if (Array.isArray(comandos) && comandos.length > 0) {
      cmd_controller.configurar_catalogo(comandos);
      ui.renderizar_tabla_leyenda_gestos(comandos);
      ui.registrar_consola(
        "RDS",
        `Catálogo cargado desde Amazon RDS: ${comandos.length} comandos para '${vehiculo?.nombre || "Excavator 3000"}'`
      );
    }
  } catch (error) {
    if (error.is_db_error || error.status === 500) {
      actualizar_rds_autentico(false, true);
    } else {
      actualizar_rds_autentico(false, false);
    }
    ui.registrar_consola(
      "WARN",
      `Usando catálogo de respaldo local (${error.message || "sin respuesta de RDS"})`
    );
  }
}

// ============================================================================
// Control de Cámara, Calibración y Simulador Sintético
// ============================================================================
async function alternar_camara() {
  detener_simulacion_sintetica();

  if (camera.activa) {
    tracker.detener_bucle();
    camera.detener(true);
    ultimas_manos_detectadas = [];
    await cmd_controller.desarmar_por_fallo("Cámara cerrada por el usuario", true);
    return;
  }

  try {
    await tracker.inicializar_modelo();
    await camera.iniciar();
    camera.establecer_espejo(document.getElementById("switch-mirror-video")?.checked ?? true);
    tracker.iniciar_bucle();
    ui.registrar_consola("CV", "Captura de cámara iniciada (modo VIDEO · 2 manos · 21 landmarks).");
  } catch (error) {
    ui.registrar_consola("ERROR", error.message);
  }
}

function ejecutar_calibracion() {
  if (!ultimas_manos_detectadas || ultimas_manos_detectadas.length === 0) {
    ui.registrar_consola(
      "WARN",
      "Coloca al menos una mano en posición neutral frente a la cámara (o en el simulador) para calibrar."
    );
    return;
  }
  calibracion_actual = calibrar_manos_neutrales(ultimas_manos_detectadas);
  const izq_ang = calibracion_actual.Left?.angulo_centro_deg ?? 0;
  const der_ang = calibracion_actual.Right?.angulo_centro_deg ?? 0;
  const badge_cal = document.getElementById("calibration-status-badge");
  if (badge_cal) {
    badge_cal.className = "badge bg-success";
    badge_cal.textContent = `Calibrado (Izq ${izq_ang}° | Der ${der_ang}°)`;
  }
  ui.registrar_consola(
    "CV",
    `Centro neutral calibrado -> Mano Izq: ${izq_ang}°, Mano Der: ${der_ang}°`
  );
}

function detener_simulacion_sintetica() {
  if (timer_simulacion_sintetica) {
    clearInterval(timer_simulacion_sintetica);
    timer_simulacion_sintetica = null;
  }
}

/**
 * Permite inyectar posturas sintéticas (21 puntos por mano) sobre el Canvas para verificar
 * todos los gestos, conflictos y pérdidas de seguimiento sin depender de iluminación (Puntos 11.2 y 12.1–12.3).
 */
function simular_escenario_sintetico(escenario) {
  detener_simulacion_sintetica();
  if (camera.activa) {
    tracker.detener_bucle();
    camera.detener(true);
  }

  const overlay = document.getElementById("camera-placeholder");
  if (overlay) overlay.classList.add("d-none");

  if (canvas_el) {
    canvas_el.width = 640;
    canvas_el.height = 360;
  }

  let manos = [];
  switch (escenario) {
    case "AMBAS_MANOS_21_PTS":
      manos = [
        { rol_mano: "Left", etiqueta_mano: "Mano Izquierda", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.28, 0.78) },
        { rol_mano: "Right", etiqueta_mano: "Mano Derecha", landmarks: generar_landmarks_sinteticos("CINCO_DEDOS", 0.72, 0.78) }
      ];
      break;
    case "IZQ_AVANZAR":
      manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.35, 0.78) }];
      break;
    case "IZQ_RETROCEDER":
      manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("REVERSA_L", 0.35, 0.78) }];
      break;
    case "IZQ_GIRAR_IZQ":
      manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("INCLINADA_IZQ", 0.35, 0.78) }];
      break;
    case "IZQ_GIRAR_DER":
      manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("INCLINADA_DER", 0.35, 0.78) }];
      break;
    case "DER_SUBIR_BRAZO":
      manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE", 0.65, 0.78) }];
      break;
    case "DER_BAJAR_BRAZO":
      manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("DOS_DEDOS", 0.65, 0.78) }];
      break;
    case "DER_PALANCA_IZQ":
      manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("TRES_DEDOS", 0.65, 0.78) }];
      break;
    case "DER_PALANCA_DER":
      manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("CUATRO_DEDOS", 0.65, 0.78) }];
      break;
    case "DER_LED":
      manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PELLIZCO_LED", 0.65, 0.78) }];
      break;
    case "DER_SONIDO":
      manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("CINCO_DEDOS", 0.65, 0.78) }];
      break;
    case "AMBOS_PUNOS":
      manos = [
        { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PUNO", 0.3, 0.75) },
        { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PUNO", 0.7, 0.75) }
      ];
      break;
    case "CONFLICTO_BIMANUAL":
      manos = [
        { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.3, 0.78) },
        { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE", 0.7, 0.78) }
      ];
      break;
    case "PERDIDA_MANOS":
      manos = [];
      break;
    default:
      break;
  }

  ui.registrar_consola("SIM", `Inyectando escenario sintético: ${escenario} during 450 ms`);
  tracker.dibujar_manos(manos);
  procesar_manos_en_pipeline(manos);

  // Mantiene el estímulo sintético durante 450 ms (cada 50 ms) para superar el filtro de 250 ms
  let ticks = 0;
  timer_simulacion_sintetica = setInterval(() => {
    ticks += 1;
    tracker.dibujar_manos(manos);
    procesar_manos_en_pipeline(manos);
    if (ticks >= 9) {
      detener_simulacion_sintetica();
    }
  }, 50);
}

// ============================================================================
// Eventos de Interfaz y Atajos de Seguridad
// ============================================================================
document.getElementById("btn-toggle-camera")?.addEventListener("click", () => {
  alternar_camara();
});

document.getElementById("btn-calibrate")?.addEventListener("click", () => {
  ejecutar_calibracion();
});

document.getElementById("switch-mirror-video")?.addEventListener("change", (e) => {
  camera.establecer_espejo(e.target.checked);
  ui.registrar_consola("CV", `Modo espejo ${e.target.checked ? "activado" : "desactivado"}`);
});

document.getElementById("switch-local-mode")?.addEventListener("change", (e) => {
  cmd_controller.establecer_modo_local(e.target.checked);
});

document.getElementById("switch-arm-send")?.addEventListener("change", (e) => {
  const ok = cmd_controller.establecer_armado(e.target.checked);
  if (!ok) {
    e.target.checked = false;
  }
});

document.getElementById("btn-emergency-stop")?.addEventListener("click", () => {
  cmd_controller.ejecutar_detener_prioritario("Botón prioritario DETENER presionado");
});

document.getElementById("btn-refresh-health")?.addEventListener("click", () => {
  cargar_datos_iniciales();
});

document.getElementById("btn-clear-console")?.addEventListener("click", () => {
  ui.limpiar_consola();
});

// Controles ajustables de filtro temporal (250 ms y 200 ms)
document.getElementById("input-confirm-ms")?.addEventListener("change", (e) => {
  const val = Math.max(100, Math.min(1500, Number(e.target.value) || 250));
  e.target.value = String(val);
  cmd_controller.confirmacion_estable_ms = val;
  ui.registrar_consola("CFG", `Filtro de confirmación estable ajustado a ${val} ms`);
});

document.getElementById("input-loss-ms")?.addEventListener("change", (e) => {
  const val = Math.max(80, Math.min(1500, Number(e.target.value) || 200));
  e.target.value = String(val);
  cmd_controller.perdida_o_ambiguedad_ms = val;
  ui.registrar_consola("CFG", `Umbral de pérdida/ambigüedad ajustado a ${val} ms`);
});

// Botones del Simulador de Landmarks Sintéticos y Suite de Pruebas Unitarias
document.querySelectorAll("[data-sim-scenario]").forEach((btn) => {
  btn.addEventListener("click", () => {
    simular_escenario_sintetico(btn.dataset.simScenario);
  });
});

document.getElementById("btn-run-unit-tests")?.addEventListener("click", () => {
  const res = ejecutar_pruebas_unitarias_geometria();
  const badge_test = document.getElementById("unit-test-result-badge");
  if (badge_test) {
    badge_test.className = res.fallidas === 0 ? "badge bg-success" : "badge bg-danger";
    badge_test.textContent = `${res.aprobadas}/${res.total} Aprobadas`;
  }
  ui.registrar_consola(
    res.fallidas === 0 ? "TEST" : "ERROR",
    `Suite unitaria geométrica ejecutada: ${res.aprobadas}/${res.total} pruebas aprobadas.`
  );
  for (const item of res.resultados) {
    ui.registrar_consola(
      item.aprobado ? "PASS" : "FAIL",
      `${item.nombre} -> ${item.detalle}`
    );
  }
});

// Atajo global de Barra Espaciadora para DETENER prioritario (Puntos 3.5 y 11.3)
window.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName || "";
  if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
    e.preventDefault();
    cmd_controller.ejecutar_detener_prioritario("Tecla Espacio (DETENER prioritario)");
  }
});

// Desarme automático cuando la página/pestaña se oculta (Punto 168)
document.addEventListener("visibilitychange", () => {
  if (document.hidden && cmd_controller.armado && !cmd_controller.modo_local) {
    cmd_controller.desarmar_por_fallo("Pestaña oculta (visibilitychange): control desarmado", true);
  }
});

// ============================================================================
// Arranque Seguro de la Aplicación (Modo Local + Desarmado)
// ============================================================================
cmd_controller.iniciar();
ws_client.conectar(config.id_vehiculo);
cargar_datos_iniciales();
setInterval(() => comprobar_conectividad_aws(true), config.health_poll_interval_ms);
ui.registrar_consola(
  "INFO",
  "Laboratorio CV 5.1 iniciado en modo LOCAL y DESARMADO. Hardware físico desconectado según lineamientos."
);

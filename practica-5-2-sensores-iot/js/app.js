/**
 * Orquestador Principal — Práctica 5.2 Electrónica Sensorial para IoT (Puntos 4–12).
 *
 * Conecta:
 * SensorManager -> orientation-engine.js + shake-engine.js -> CommandController -> REST /movimientos + WSS.
 * Inicia siempre en estado DESARMADO y MODO LOCAL por seguridad.
 */
import { config } from "./config.js";
import { ApiClient, crear_adaptador_comandos_rest } from "./api-client.js";
import { WsClient } from "./ws-client.js";
import { SensorManager } from "./sensor-manager.js";
import {
  es_numero_finito,
  capturar_calibracion_neutral,
  recalibrar_rumbo_alpha,
  evaluar_orientacion
} from "./orientation-engine.js";
import { evaluar_sacudida } from "./shake-engine.js";
import { CommandController } from "./command-controller.js";
import { UiManager } from "./ui.js";

const api = new ApiClient();
const adaptador_rest = crear_adaptador_comandos_rest(api);
const ui = new UiManager();

let api_en_linea = false;
let rds_confirmado = false;
let fallos_consecutivos_api = 0;

let calibracion_actual = null;
let muestras_para_autocal = 0;
let estado_orientacion_previo = null;
let estado_sacudida_previo = null;
let ultima_muestra_orientacion = { alpha: 0, beta: 35, gamma: 0, screen_angle: 0, timestamp_ms: 0 };
let ultima_evaluacion_ori = null;
let ultima_evaluacion_shake = {
  detectado: false,
  simbolo: null,
  codigo: null,
  en_reconocimiento: false,
  bloqueado: false,
  fiable: false,
  fuente: "no_disponible",
  a_vertical_mundo: null,
  lineal: null
};

function actualizar_rds_autentico(disponible, es_error_db = false) {
  if (es_error_db) {
    rds_confirmado = false;
    ui.actualizar_indicador_rds("offline", "Error RDS / SP");
    return;
  }
  if (disponible) {
    rds_confirmado = true;
    ui.actualizar_indicador_rds("online", "Disponible (Verificado)");
    return;
  }
  if (!api_en_linea) {
    rds_confirmado = false;
    ui.actualizar_indicador_rds("neutral", "Sin verificar (API caída)");
  } else if (!rds_confirmado) {
    ui.actualizar_indicador_rds("neutral", "Sin verificar");
  }
}

const cmd_controller = new CommandController(adaptador_rest, {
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
  on_log: (tipo, mensaje) => {
    ui.registrar_consola(tipo, mensaje);
  },
  on_rds_confirmado: (ok, es_error_db = false) => {
    actualizar_rds_autentico(ok, es_error_db);
  },
  on_estado_habilitacion: (estado_hab) => {
    ui.actualizar_estado_habilitacion(estado_hab);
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
      ui.registrar_consola("WSS", `Evento estado_inicial recibido para vehículo #${payload.id_vehiculo ?? config.id_vehiculo}`);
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

const sensor_manager = new SensorManager({
  on_estado_sensores: (estado, texto) => {
    ui.actualizar_indicador_sensores(estado, texto, sensor_manager.modo_simulacion);
    cmd_controller.establecer_sensores_activos(estado === "online");
  },
  on_orientacion: (muestra) => {
    procesar_orientacion(muestra);
  },
  on_motion: (muestra_motion) => {
    procesar_movimiento(muestra_motion);
  },
  on_log: (tipo, msg) => {
    ui.registrar_consola(tipo, msg);
  }
});

function procesar_orientacion(muestra) {
  ultima_muestra_orientacion = muestra;
  const ahora = muestra.timestamp_ms || performance.now();

  if (
    !calibracion_actual?.calibrado &&
    !sensor_manager.modo_simulacion &&
    sensor_manager.activos &&
    es_numero_finito(muestra?.alpha) &&
    es_numero_finito(muestra?.beta) &&
    es_numero_finito(muestra?.gamma)
  ) {
    muestras_para_autocal += 1;
    if (muestras_para_autocal >= 6) {
      const cal = capturar_calibracion_neutral({ ...muestra, timestamp_ms: ahora });
      if (cal.calibrado) {
        calibracion_actual = cal;
        estado_orientacion_previo = null;
        ui.actualizar_estado_calibracion(cal);
        ui.registrar_consola(
          "SENS",
          "Calibración neutral inicial capturada (sostén el teléfono recto y pulsa Calibrar si cambias de postura)"
        );
      }
    }
  }

  const ev_ori = evaluar_orientacion(
    muestra,
    calibracion_actual,
    config.orientacion,
    estado_orientacion_previo,
    ahora
  );
  estado_orientacion_previo = ev_ori.siguiente_estado;
  ultima_evaluacion_ori = ev_ori;

  ui.actualizar_lecturas_orientacion(ev_ori, muestra.screen_angle ?? 0);
  cmd_controller.actualizar(
    {
      orientacion_eval: ev_ori,
      sacudida_eval: ultima_evaluacion_shake
        ? { ...ultima_evaluacion_shake, detectado: false }
        : null
    },
    ahora
  );
}

function procesar_movimiento(muestra_motion) {
  const ahora = muestra_motion.timestamp_ms || performance.now();
  const ori_para_proyeccion = {
    beta: ultima_muestra_orientacion?.beta ?? 0,
    gamma: ultima_muestra_orientacion?.gamma ?? 0
  };

  const ev_shake = evaluar_sacudida(
    muestra_motion,
    ori_para_proyeccion,
    config.sacudida,
    estado_sacudida_previo,
    ahora
  );
  estado_sacudida_previo = ev_shake.siguiente_estado;
  ultima_evaluacion_shake = ev_shake;

  ui.actualizar_lecturas_aceleracion(ev_shake, muestra_motion);
  cmd_controller.actualizar(
    {
      orientacion_eval: ultima_evaluacion_ori,
      sacudida_eval: ev_shake
    },
    ahora
  );
}

// ============================================================================
// Salud AWS y Carga del Catálogo Real en Amazon RDS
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
      ui.actualizar_indicador_rds("online", "Disponible (Verificado)");
    }
    cmd_controller.establecer_disponibilidad_red({ api: true });
  } catch (_err) {
    fallos_consecutivos_api += 1;
    if (!silencioso || fallos_consecutivos_api >= 2) {
      api_en_linea = false;
      rds_confirmado = false;
      ui.actualizar_indicador_api("offline", "No disponible");
      ui.actualizar_indicador_rds("neutral", "Sin verificar (API caída)");
      cmd_controller.establecer_disponibilidad_red({ api: false });
    }
  }
}

async function cargar_datos_iniciales() {
  ui.renderizar_tabla_leyenda();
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
      ui.registrar_consola(
        "RDS",
        `Catálogo cargado desde Amazon RDS: ${comandos.length} comandos para '${vehiculo?.nombre || "Excavator 3000"}'`
      );
    }
  } catch (error) {
    actualizar_rds_autentico(false, Boolean(error.is_db_error || error.status === 500));
    ui.registrar_consola("WARN", `Usando catálogo de respaldo local (${error.message || "sin RDS"})`);
  }
}

// ============================================================================
// Eventos de Sensores, Calibración, Habilitación Mantenida y Simulador
// ============================================================================
document.getElementById("btn-toggle-sensors")?.addEventListener("click", async () => {
  if (sensor_manager.activos) {
    sensor_manager.desactivar("Sensores desactivados");
    calibracion_actual = null;
    muestras_para_autocal = 0;
    estado_orientacion_previo = null;
    ui.actualizar_estado_calibracion(null);
    ui.actualizar_boton_sensores(false);
    await cmd_controller.desarmar_por_fallo("Sensores desactivados por el usuario", true);
    return;
  }

  try {
    calibracion_actual = null;
    muestras_para_autocal = 0;
    estado_orientacion_previo = null;
    ui.actualizar_estado_calibracion(null);
    await sensor_manager.activar();
    ui.actualizar_boton_sensores(true);
  } catch (error) {
    ui.actualizar_boton_sensores(false);
    ui.registrar_consola("ERROR", error.message);
  }
});

document.getElementById("btn-calibrate")?.addEventListener("click", () => {
  const muestra_cal = { ...ultima_muestra_orientacion, timestamp_ms: performance.now() };
  const cal = capturar_calibracion_neutral(muestra_cal);
  if (!cal.calibrado) {
    ui.registrar_consola("WARN", "Sin lectura válida para calibrar. Activa sensores o usa el simulador.");
    return;
  }
  calibracion_actual = cal;
  estado_orientacion_previo = null;
  ui.actualizar_estado_calibracion(cal);
  ui.registrar_consola(
    "SENS",
    `Centro neutral calibrado -> Alpha: ${cal.alpha}°, Beta: ${cal.beta}°, Gamma: ${cal.gamma}°`
  );
  procesar_orientacion(muestra_cal);
});

document.getElementById("switch-local-mode")?.addEventListener("change", (e) => {
  ui.mostrar_alerta_seguridad("");
  cmd_controller.establecer_modo_local(e.target.checked);
});

document.getElementById("switch-arm-send")?.addEventListener("change", (e) => {
  if (e.target.checked && sensor_manager.modo_simulacion && !sensor_manager.activos) {
    e.target.checked = false;
    const msg =
      "Simulación de escritorio restringida a Modo Local. Usa sensores reales del teléfono para enviar a AWS.";
    ui.registrar_consola("WARN", msg);
    ui.mostrar_alerta_seguridad(msg, "warning");
    return;
  }
  const ok = cmd_controller.establecer_armado(e.target.checked);
  if (!ok) {
    e.target.checked = false;
    const motivo = cmd_controller.ultimo_error_armado || "No se pudo habilitar el envío a AWS.";
    ui.mostrar_alerta_seguridad(motivo, "warning");
    return;
  }
  ui.mostrar_alerta_seguridad("");
});

document.getElementById("btn-emergency-stop")?.addEventListener("click", () => {
  cmd_controller.detener("Botón prioritario DETENER presionado");
});

document.getElementById("btn-refresh-health")?.addEventListener("click", () => {
  ws_client.conectar(config.id_vehiculo, true);
  cargar_datos_iniciales();
});

document.getElementById("btn-clear-console")?.addEventListener("click", () => {
  ui.limpiar_consola();
});

// Botón ergonómico "Mantener presionado para mover"
const btn_hold = document.getElementById("btn-hold-enable");
if (btn_hold) {
  const activar_hold = (e) => {
    e.preventDefault();
    try {
      btn_hold.setPointerCapture?.(e.pointerId);
    } catch (_err) {}
    cmd_controller.establecer_habilitacion_mantenida(true);
    if (calibracion_actual?.calibrado && !sensor_manager.modo_simulacion) {
      calibracion_actual = recalibrar_rumbo_alpha(calibracion_actual, ultima_muestra_orientacion);
      if (estado_orientacion_previo?.filtrado) {
        estado_orientacion_previo.filtrado.delta_alpha = 0;
      }
      if (es_numero_finito(ultima_muestra_orientacion?.alpha)) {
        procesar_orientacion({ ...ultima_muestra_orientacion, timestamp_ms: performance.now() });
      }
    }
  };
  const soltar_hold = (e) => {
    e?.preventDefault?.();
    if (!document.getElementById("sim-hold-lock")?.checked) {
      cmd_controller.establecer_habilitacion_mantenida(false);
    }
  };
  btn_hold.addEventListener("contextmenu", (e) => e.preventDefault());
  btn_hold.addEventListener("pointerdown", activar_hold);
  btn_hold.addEventListener("pointerup", soltar_hold);
  btn_hold.addEventListener("pointercancel", soltar_hold);
  btn_hold.addEventListener("lostpointercapture", soltar_hold);
  btn_hold.addEventListener("keydown", (e) => {
    if (e.code === "Enter") {
      e.preventDefault();
      cmd_controller.establecer_habilitacion_mantenida(true);
    }
  });
  btn_hold.addEventListener("keyup", (e) => {
    if (e.code === "Enter") {
      cmd_controller.establecer_habilitacion_mantenida(false);
    }
  });
}

// Botones táctiles para mecanismos restantes del catálogo
document.querySelectorAll("[data-tactile-code]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const cod = Number(btn.dataset.tactileCode);
    cmd_controller.ejecutar_comando_tactil(cod, `Botón táctil (${btn.textContent.trim()})`);
  });
});

// Simulador Local de Escritorio
const emitir_desde_sliders = () => {
  if (!cmd_controller.modo_local) {
    cmd_controller.establecer_modo_local(true);
  }
  const alpha = Number(document.getElementById("sim-alpha")?.value || 0);
  const beta = Number(document.getElementById("sim-beta")?.value || 35);
  const gamma = Number(document.getElementById("sim-gamma")?.value || 0);
  document.getElementById("sim-alpha-val").textContent = `${alpha}°`;
  document.getElementById("sim-beta-val").textContent = `${beta}°`;
  document.getElementById("sim-gamma-val").textContent = `${gamma}°`;

  if (!calibracion_actual?.calibrado) {
    calibracion_actual = capturar_calibracion_neutral({ alpha: 0, beta: 35, gamma: 0, screen_angle: 0 });
    ui.actualizar_estado_calibracion(calibracion_actual);
  }
  sensor_manager.inyectar_orientacion_simulada({ alpha, beta, gamma, screen_angle: 0 });
};

["sim-alpha", "sim-beta", "sim-gamma"].forEach((id) => {
  document.getElementById(id)?.addEventListener("input", emitir_desde_sliders);
});

document.getElementById("sim-hold-lock")?.addEventListener("change", (e) => {
  cmd_controller.establecer_habilitacion_mantenida(e.target.checked);
});

document.querySelectorAll("[data-sim-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!cmd_controller.modo_local) cmd_controller.establecer_modo_local(true);
    const preset = btn.dataset.simPreset;
    const hold_chk = document.getElementById("sim-hold-lock");
    if (hold_chk && !hold_chk.checked) {
      hold_chk.checked = true;
      cmd_controller.establecer_habilitacion_mantenida(true);
    }

    if (!calibracion_actual?.calibrado) {
      calibracion_actual = capturar_calibracion_neutral({ alpha: 0, beta: 35, gamma: 0, screen_angle: 0 });
      ui.actualizar_estado_calibracion(calibracion_actual);
    }

    const set_sliders = (a, b, g) => {
      document.getElementById("sim-alpha").value = String(a);
      document.getElementById("sim-beta").value = String(b);
      document.getElementById("sim-gamma").value = String(g);
      document.getElementById("sim-alpha-val").textContent = `${a}°`;
      document.getElementById("sim-beta-val").textContent = `${b}°`;
      document.getElementById("sim-gamma-val").textContent = `${g}°`;
    };

    switch (preset) {
      case "NEUTRAL":
        set_sliders(0, 35, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 0 });
        break;
      case "AVANZAR":
        set_sliders(0, 12, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 12, gamma: 0 });
        setTimeout(() => sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 12, gamma: 0 }), config.control_seguro.confirmacion_estable_ms + 30);
        break;
      case "RETROCEDER":
        set_sliders(0, 58, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 58, gamma: 0 });
        setTimeout(() => sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 58, gamma: 0 }), config.control_seguro.confirmacion_estable_ms + 30);
        break;
      case "GIRO_IZQ":
        set_sliders(0, 35, -24);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: -24 });
        setTimeout(() => sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: -24 }), config.control_seguro.confirmacion_estable_ms + 30);
        break;
      case "GIRO_DER":
        set_sliders(0, 35, 24);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 24 });
        setTimeout(() => sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 24 }), config.control_seguro.confirmacion_estable_ms + 30);
        break;
      case "CABINA_IZQ":
        set_sliders(32, 35, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 32, beta: 35, gamma: 0 });
        setTimeout(() => sensor_manager.inyectar_orientacion_simulada({ alpha: 32, beta: 35, gamma: 0 }), config.control_seguro.confirmacion_estable_ms + 30);
        break;
      case "CABINA_DER":
        set_sliders(328, 35, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 328, beta: 35, gamma: 0 });
        setTimeout(() => sensor_manager.inyectar_orientacion_simulada({ alpha: 328, beta: 35, gamma: 0 }), config.control_seguro.confirmacion_estable_ms + 30);
        break;
      case "SACUDIDA_ARRIBA":
        set_sliders(0, 35, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 0 });
        sensor_manager.inyectar_sacudida_simulada("ARRIBA", { alpha: 0, beta: 35, gamma: 0 });
        break;
      case "SACUDIDA_ABAJO":
        set_sliders(0, 35, 0);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 0 });
        sensor_manager.inyectar_sacudida_simulada("ABAJO", { alpha: 0, beta: 35, gamma: 0 });
        break;
      case "CONFLICTO":
        set_sliders(35, 10, 26);
        sensor_manager.inyectar_orientacion_simulada({ alpha: 35, beta: 10, gamma: 26 });
        break;
      case "NULL":
        sensor_manager.inyectar_orientacion_simulada({ alpha: null, beta: null, gamma: null });
        break;
      default:
        break;
    }
  });
});

// Ajustes dinámicos de umbrales
document.getElementById("cfg-zm-orugas")?.addEventListener("change", (e) => {
  const v = Math.max(4, Math.min(25, Number(e.target.value) || 10));
  e.target.value = String(v);
  config.orientacion.zona_muerta_orugas_deg = v;
  config.orientacion.umbral_activar_orugas_deg = v + 6;
});
document.getElementById("cfg-zm-cabina")?.addEventListener("change", (e) => {
  const v = Math.max(6, Math.min(35, Number(e.target.value) || 15));
  e.target.value = String(v);
  config.orientacion.zona_muerta_cabina_deg = v;
  config.orientacion.umbral_activar_cabina_deg = v + 3;
});
document.getElementById("cfg-confirm-ms")?.addEventListener("change", (e) => {
  const v = Math.max(100, Math.min(1000, Number(e.target.value) || 250));
  e.target.value = String(v);
  cmd_controller.confirmacion_estable_ms = v;
});
document.getElementById("cfg-shake-ms2")?.addEventListener("change", (e) => {
  const v = Math.max(1.5, Math.min(15, Number(e.target.value) || 3.4));
  e.target.value = String(v);
  config.sacudida.umbral_ms2 = v;
});
document.getElementById("cfg-pulse-ms")?.addEventListener("change", (e) => {
  const v = Math.max(400, Math.min(3000, Number(e.target.value) || 1200));
  e.target.value = String(v);
  config.sacudida.pulso_simulado_ms = v;
  cmd_controller.pulso_simulado_ms = v;
});
document.getElementById("cfg-inv-pitch")?.addEventListener("change", (e) => {
  config.orientacion.invertir_inclinacion = e.target.checked;
});
document.getElementById("cfg-inv-yaw")?.addEventListener("change", (e) => {
  config.orientacion.invertir_cabina = e.target.checked;
});

// Seguridad global: Espacio -> DETENER; ocultar página -> desarme y STOP
window.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName || "";
  if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
    e.preventDefault();
    cmd_controller.detener("Tecla Espacio (DETENER prioritario)");
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (cmd_controller.armado && !cmd_controller.modo_local) {
    cmd_controller.desarmar_por_fallo("Pantalla oculta (visibilitychange)", true);
  } else if (cmd_controller.habilitacion_mantenida) {
    cmd_controller.establecer_habilitacion_mantenida(false);
  }
});

window.addEventListener("pagehide", () => {
  if (cmd_controller.armado && !cmd_controller.modo_local) {
    cmd_controller.desarmar_por_fallo("Página cerrada o en segundo plano (pagehide)", true);
  } else if (cmd_controller.habilitacion_mantenida) {
    cmd_controller.establecer_habilitacion_mantenida(false);
  }
});

// Arranque seguro inicial
cmd_controller.iniciar();
ws_client.conectar(config.id_vehiculo);
cargar_datos_iniciales();
setInterval(() => comprobar_conectividad_aws(true), config.health_poll_interval_ms);
ui.registrar_consola("INFO", "Aplicación 5.2 iniciada en modo LOCAL y DESARMADO. Activa sensores o usa el simulador.");

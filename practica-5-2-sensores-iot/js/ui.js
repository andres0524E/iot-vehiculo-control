/**
 * Gestor de Interfaz de Usuario (UI) con sanitización textContent (Puntos 3.1–3.5, 10.4).
 * Jamás inserta datos remotos mediante innerHTML.
 */
import { config } from "./config.js";

const SIGLAS = new Set(["LED", "LEDS", "WSS", "AWS", "RDS", "HTTP", "API", "IOT"]);

const NOMBRES_AMIGABLES_CODIGO = {
  1: "Avanzar",
  2: "Retroceder",
  3: "Palanca a la izquierda",
  4: "Palanca a la derecha",
  5: "Bajar brazo",
  6: "Subir brazo",
  7: "Giro a la derecha",
  8: "Giro a la izquierda",
  9: "Detener",
  10: "Sonido",
  11: "Luz LED",
  12: "Demo software",
  13: "Giro 90° izq.",
  14: "Giro 90° der.",
  15: "Vuelta 360°"
};

export function formatear_nombre_legible(texto, codigo = null) {
  if (codigo !== null && NOMBRES_AMIGABLES_CODIGO[Number(codigo)]) {
    return NOMBRES_AMIGABLES_CODIGO[Number(codigo)];
  }
  const norm = String(texto ?? "").toLowerCase().replace(/_/g, " ").trim();
  if (norm.includes("palanca") && norm.includes("izq")) return "Palanca a la izquierda";
  if (norm.includes("palanca") && norm.includes("der")) return "Palanca a la derecha";
  if (norm.includes("girar") && norm.includes("izq")) return "Giro a la izquierda";
  if (norm.includes("girar") && norm.includes("der")) return "Giro a la derecha";
  if (norm.includes("subir") && norm.includes("brazo")) return "Subir brazo";
  if (norm.includes("bajar") && norm.includes("brazo")) return "Bajar brazo";
  if (norm === "led" || norm === "luz") return "Luz LED";
  if (norm === "sonido") return "Sonido";
  if (norm.includes("detener")) return "Detener";
  if (norm.includes("avanzar")) return "Avanzar";
  if (norm.includes("retroceder")) return "Retroceder";
  return String(texto ?? "")
    .replace(/_/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) =>
      SIGLAS.has(p.toUpperCase())
        ? p.toUpperCase()
        : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()
    )
    .join(" ");
}

function nombre_amigable_simbolo(simbolo) {
  if (!simbolo || simbolo === "NEUTRAL") return "Neutral (Detener)";
  if (simbolo === "TRANSICION") return "En transición";
  if (simbolo === "RECONOCIENDO_SACUDIDA") return "Detectando sacudida...";
  if (simbolo === "CONFLICTO_EJES") return "Conflicto de ejes (Detener)";
  if (simbolo === "DATOS_INVALIDOS" || simbolo === "DATOS_ATRASADOS") return "Sensor inválido (Detener)";
  if (simbolo === "DETENER_PRIORITARIO") return "Detener";
  if (String(simbolo).startsWith("TACTIL_")) {
    const cod = Number(String(simbolo).replace("TACTIL_", ""));
    if (NOMBRES_AMIGABLES_CODIGO[cod]) return NOMBRES_AMIGABLES_CODIGO[cod];
  }
  return config.mapa_gestos[simbolo]?.etiqueta || formatear_nombre_legible(simbolo);
}

export function formatear_hora_local(iso_o_date = null) {
  try {
    const d = iso_o_date ? new Date(iso_o_date) : new Date();
    if (Number.isNaN(d.getTime())) return new Date().toLocaleTimeString("es-MX", { hour12: false });
    return d.toLocaleTimeString("es-MX", { hour12: false });
  } catch (_e) {
    return "";
  }
}

export class UiManager {
  constructor() {
    this.el_vehicle_name = document.getElementById("vehicle-name");
    this.el_vehicle_meta = document.getElementById("vehicle-meta");

    this.ind_sensors = document.getElementById("ind-sensors");
    this.ind_sensors_icon = document.getElementById("ind-sensors-icon");
    this.ind_sensors_text = document.getElementById("ind-sensors-text");

    this.ind_ws = document.getElementById("ind-ws");
    this.ind_ws_icon = document.getElementById("ind-ws-icon");
    this.ind_ws_text = document.getElementById("ind-ws-text");

    this.ind_api = document.getElementById("ind-api");
    this.ind_api_icon = document.getElementById("ind-api-icon");
    this.ind_api_text = document.getElementById("ind-api-text");

    this.ind_rds = document.getElementById("ind-rds");
    this.ind_rds_icon = document.getElementById("ind-rds-icon");
    this.ind_rds_text = document.getElementById("ind-rds-text");

    this.btn_toggle_sensors = document.getElementById("btn-toggle-sensors");
    this.sim_warning_badge = document.getElementById("sim-warning-badge");
    this.shake_status_badge = document.getElementById("shake-status-badge");
    this.calibration_badge = document.getElementById("calibration-status-badge");

    // Visualizadores 3D y agujas
    this.sensor_stage = document.getElementById("sensor-stage");
    this.sensor_hud = document.getElementById("sensor-hud");
    this.hud_ring_progress = document.getElementById("hud-ring-progress");
    this.hud_action_icon = document.getElementById("hud-action-icon");
    this.hud_action_title = document.getElementById("hud-action-title");
    this.hud_action_sub = document.getElementById("hud-action-sub");

    this.phone_3d = document.getElementById("phone-3d");
    this.phone_dir_arrow = document.getElementById("phone-dir-arrow");
    this.phone_pitch_tag = document.getElementById("phone-pitch-tag");
    this.compass_needle = document.getElementById("compass-needle");
    this.compass_rel_text = document.getElementById("compass-rel-text");
    this.bubble_dot = document.getElementById("bubble-dot");
    this.neutral_state_text = document.getElementById("neutral-state-text");

    // Lecturas en grados y m/s²
    this.ori_screen_angle = document.getElementById("ori-screen-angle");
    this.val_alpha = document.getElementById("val-alpha");
    this.val_beta = document.getElementById("val-beta");
    this.val_gamma = document.getElementById("val-gamma");
    this.rel_alpha = document.getElementById("rel-alpha");
    this.rel_beta = document.getElementById("rel-beta");
    this.rel_gamma = document.getElementById("rel-gamma");

    this.acc_source_badge = document.getElementById("acc-source-badge");
    this.val_acc_xyz = document.getElementById("val-acc-xyz");
    this.val_acc_vert = document.getElementById("val-acc-vert");
    this.val_acc_g = document.getElementById("val-acc-g");

    // Habilitación mantenida y controles táctiles
    this.btn_hold_enable = document.getElementById("btn-hold-enable");
    this.hold_enable_icon = document.getElementById("hold-enable-icon");
    this.hold_enable_title = document.getElementById("hold-enable-title");
    this.hold_enable_sub = document.getElementById("hold-enable-sub");
    this.fallback_arm_note = document.getElementById("fallback-arm-note");

    // LCD y pipeline
    this.sys_state_badge = document.getElementById("sys-state-badge");
    this.sys_state_detail = document.getElementById("sys-state-detail");
    this.stage_gesture_name = document.getElementById("stage-gesture-name");
    this.stage_gesture_meta = document.getElementById("stage-gesture-meta");
    this.stability_bar = document.getElementById("gesture-stability-bar");
    this.stability_pct = document.getElementById("gesture-stability-pct");

    this.stage_req_cmd = document.getElementById("stage-req-cmd");
    this.stage_req_meta = document.getElementById("stage-req-meta");
    this.stage_http_status = document.getElementById("stage-http-status");
    this.stage_http_meta = document.getElementById("stage-http-meta");
    this.stage_wss_event = document.getElementById("stage-wss-event");
    this.stage_wss_meta = document.getElementById("stage-wss-meta");

    this.switch_local_mode = document.getElementById("switch-local-mode");
    this.switch_arm_send = document.getElementById("switch-arm-send");
    this.safety_alert = document.getElementById("safety-alert");

    this.sensor_legend_tbody = document.getElementById("sensor-legend-tbody");
    this.console_log_list = document.getElementById("sensor-console-log");
    this.max_log_items = 50;
  }

  actualizar_datos_vehiculo(vehiculo) {
    if (!vehiculo) return;
    const raw = String(vehiculo.nombre || config.nombre_vehiculo_default);
    const limpio = raw.toLowerCase().includes("excavadora") ? "Excavator 3000" : raw;
    if (this.el_vehicle_name) this.el_vehicle_name.textContent = limpio;
    if (this.el_vehicle_meta) {
      this.el_vehicle_meta.textContent = "Control sensorial · Giroscopio y acelerómetro";
    }
  }

  actualizar_indicador_sensores(estado, texto, es_simulacion = false) {
    this._aplicar_estilo_indicador(this.ind_sensors, this.ind_sensors_icon, this.ind_sensors_text, estado, texto, {
      online: "bi-phone-vibrate-fill",
      connecting: "bi-arrow-repeat",
      warning: "bi-pc-display",
      neutral: "bi-phone",
      offline: "bi-exclamation-triangle-fill"
    });

    if (this.sim_warning_badge) {
      this.sim_warning_badge.classList.toggle("d-none", !es_simulacion);
    }
  }

  actualizar_boton_sensores(activos) {
    if (!this.btn_toggle_sensors) return;
    this.btn_toggle_sensors.className = activos
      ? "btn btn-sm btn-outline-danger fw-bold"
      : "btn btn-sm btn-warning text-dark fw-bold";
    this.btn_toggle_sensors.innerHTML = activos
      ? '<i class="bi bi-stop-circle-fill" aria-hidden="true"></i> <span>Desactivar Sensores</span>'
      : '<i class="bi bi-broadcast" aria-hidden="true"></i> <span>Activar Sensores</span>';
  }

  actualizar_indicador_ws(estado, texto) {
    this._aplicar_estilo_indicador(this.ind_ws, this.ind_ws_icon, this.ind_ws_text, estado, texto, {
      online: "bi-wifi",
      connecting: "bi-arrow-repeat",
      neutral: "bi-wifi-off",
      offline: "bi-wifi-off"
    });
  }

  actualizar_indicador_api(estado, texto) {
    this._aplicar_estilo_indicador(this.ind_api, this.ind_api_icon, this.ind_api_text, estado, texto, {
      online: "bi-cloud-check-fill",
      connecting: "bi-cloud-arrow-up",
      neutral: "bi-cloud-minus",
      offline: "bi-cloud-slash-fill"
    });
  }

  actualizar_indicador_rds(estado, texto) {
    this._aplicar_estilo_indicador(this.ind_rds, this.ind_rds_icon, this.ind_rds_text, estado, texto, {
      online: "bi-database-fill-check",
      connecting: "bi-arrow-repeat",
      neutral: "bi-database-dash",
      offline: "bi-database-fill-exclamation"
    });
  }

  _aplicar_estilo_indicador(card, icon_el, text_el, estado, texto, iconos) {
    if (!card || !icon_el || !text_el) return;
    card.className = "status-card";
    if (estado === "online") {
      card.classList.add("status-online");
      icon_el.className = `bi ${iconos.online} status-icon`;
    } else if (estado === "connecting" || estado === "warning") {
      card.classList.add("status-warning");
      icon_el.className = `bi ${iconos[estado] || iconos.connecting} status-icon`;
    } else if (estado === "neutral") {
      card.classList.add("status-neutral");
      icon_el.className = `bi ${iconos.neutral} status-icon`;
    } else {
      card.classList.add("status-offline");
      icon_el.className = `bi ${iconos.offline} status-icon`;
    }
    text_el.textContent = String(texto ?? "");
  }

  actualizar_estado_calibracion(calibracion) {
    if (!this.calibration_badge) return;
    if (calibracion?.calibrado) {
      this.calibration_badge.className = "badge bg-success";
      this.calibration_badge.textContent = "Calibrado";
    } else {
      this.calibration_badge.className = "badge bg-secondary";
      this.calibration_badge.textContent = "Sin calibrar";
    }
  }

  mostrar_alerta_seguridad(mensaje, tipo = "warning") {
    if (!this.safety_alert) return;
    const texto = String(mensaje || "").trim();
    if (!texto) {
      this.safety_alert.classList.add("d-none");
      this.safety_alert.classList.remove("is-danger");
      this.safety_alert.textContent = "";
      return;
    }
    this.safety_alert.textContent = texto;
    this.safety_alert.classList.remove("d-none");
    this.safety_alert.classList.toggle("is-danger", tipo === "danger" || tipo === "error");
  }

  actualizar_estado_sistema(estado, detalle, flags = {}) {
    if (this.sys_state_badge) {
      const clases = {
        DESARMADO: "badge bg-secondary",
        LOCAL: "badge bg-info text-dark",
        ARMADO: "badge bg-success",
        ENVIANDO: "badge bg-warning text-dark",
        ERROR: "badge bg-danger"
      };
      this.sys_state_badge.className = clases[estado] || "badge bg-secondary";
      this.sys_state_badge.textContent = String(estado || "DESARMADO");
    }
    if (this.sys_state_detail && detalle) {
      this.sys_state_detail.textContent = String(detalle);
    }
    if (this.switch_local_mode && typeof flags.modo_local === "boolean") {
      this.switch_local_mode.checked = flags.modo_local;
    }
    if (this.switch_arm_send && typeof flags.armado === "boolean") {
      this.switch_arm_send.checked = flags.armado;
    }
    if (flags.armado === true || estado === "ARMADO") {
      this.mostrar_alerta_seguridad("");
    }
  }

  actualizar_estado_habilitacion({ habilitada, requiere_neutral }) {
    if (!this.btn_hold_enable || !this.hold_enable_title || !this.hold_enable_sub) return;
    this.btn_hold_enable.setAttribute("aria-pressed", String(Boolean(habilitada)));

    this.btn_hold_enable.classList.remove("is-active", "is-wait-neutral");
    if (!habilitada) {
      this.hold_enable_icon.className = "bi bi-hand-index-thumb-fill";
      this.hold_enable_title.textContent = "Mantener presionado para mover";
      this.hold_enable_sub.textContent = "Al soltar se detiene de inmediato por seguridad";
      return;
    }

    if (requiere_neutral) {
      this.btn_hold_enable.classList.add("is-wait-neutral");
      this.hold_enable_icon.className = "bi bi-bullseye";
      this.hold_enable_title.textContent = "Vuelve al centro neutral para habilitar";
      this.hold_enable_sub.textContent = "Manteniendo presionado · Coloca el teléfono estable en el centro";
    } else {
      this.btn_hold_enable.classList.add("is-active");
      this.hold_enable_icon.className = "bi bi-check-circle-fill";
      this.hold_enable_title.textContent = "Habilitación ACTIVA · Mueve el teléfono";
      this.hold_enable_sub.textContent = "Suelta este botón en cualquier momento para DETENER";
    }
  }

  actualizar_lecturas_orientacion(evaluacion_ori, screen_angle = 0) {
    if (!evaluacion_ori) return;
    const m = evaluacion_ori.metricas || {};
    const da = Number(m.delta_alpha || 0);
    const db = Number(m.delta_beta || 0);
    const dg = Number(m.delta_gamma || 0);

    if (this.ori_screen_angle) this.ori_screen_angle.textContent = `${screen_angle}°`;
    if (this.val_alpha) this.val_alpha.textContent = `${m.alpha_raw ?? 0}°`;
    if (this.val_beta) this.val_beta.textContent = `${m.beta_raw ?? 0}°`;
    if (this.val_gamma) this.val_gamma.textContent = `${m.gamma_raw ?? 0}°`;

    if (this.rel_alpha) this.rel_alpha.textContent = `(Δ ${da >= 0 ? "+" : ""}${da.toFixed(1)}°)`;
    if (this.rel_beta) this.rel_beta.textContent = `(Δ ${db >= 0 ? "+" : ""}${db.toFixed(1)}°)`;
    if (this.rel_gamma) this.rel_gamma.textContent = `(Δ ${dg >= 0 ? "+" : ""}${dg.toFixed(1)}°)`;

    // Teléfono 3D visual
    if (this.phone_3d) {
      const rx = Math.max(-42, Math.min(42, -db));
      const ry = Math.max(-42, Math.min(42, dg));
      const rz = Math.max(-35, Math.min(35, -da * 0.5));
      this.phone_3d.style.transform = `rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) rotateZ(${rz.toFixed(1)}deg)`;
    }
    if (this.phone_pitch_tag) {
      this.phone_pitch_tag.textContent = `${db.toFixed(0)}° / ${dg.toFixed(0)}°`;
    }
    if (this.phone_dir_arrow) {
      const mapa_flechas = {
        INCLINAR_ADELANTE: "bi-arrow-up-circle-fill text-success",
        INCLINAR_ATRAS: "bi-arrow-down-circle-fill text-warning",
        INCLINAR_IZQUIERDA: "bi-arrow-left-circle-fill text-info",
        INCLINAR_DERECHA: "bi-arrow-right-circle-fill text-info",
        ROTAR_CABINA_IZQ: "bi-arrow-counterclockwise text-warning",
        ROTAR_CABINA_DER: "bi-arrow-clockwise text-warning",
        CONFLICTO_EJES: "bi-exclamation-octagon-fill text-danger",
        NEUTRAL: "bi-record-circle text-success"
      };
      this.phone_dir_arrow.className = `bi ${mapa_flechas[evaluacion_ori.simbolo] || "bi-record-circle"} phone-dir-arrow`;
    }

    // Brújula relativa (-180..+180)
    if (this.compass_needle) {
      this.compass_needle.style.transform = `rotate(${(-da).toFixed(1)}deg)`;
    }
    if (this.compass_rel_text) {
      this.compass_rel_text.textContent = `${da >= 0 ? "+" : ""}${da.toFixed(1)}°`;
    }

    // Burbuja 2D (escala max 32 px para +-40°)
    if (this.bubble_dot) {
      const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
      const px = clamp((dg / 40) * 28, 28);
      const py = clamp((db / 40) * 28, 28);
      this.bubble_dot.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
    }
    if (this.neutral_state_text) {
      this.neutral_state_text.textContent = evaluacion_ori.es_neutral
        ? "En neutral"
        : nombre_amigable_simbolo(evaluacion_ori.simbolo);
    }

    if (this.stage_gesture_name && this.stage_gesture_meta) {
      this.stage_gesture_name.textContent = nombre_amigable_simbolo(evaluacion_ori.simbolo);
      this.stage_gesture_meta.textContent = evaluacion_ori.motivo || "";
    }
  }

  actualizar_lecturas_aceleracion(evaluacion_shake, muestra_motion = null) {
    if (!evaluacion_shake) return;

    const lin = evaluacion_shake.lineal;
    const g = muestra_motion?.accelerationIncludingGravity;

    if (this.val_acc_xyz) {
      this.val_acc_xyz.textContent = lin
        ? `${Number(lin.x).toFixed(1)} / ${Number(lin.y).toFixed(1)} / ${Number(lin.z).toFixed(1)}`
        : "null / null / null";
    }
    if (this.val_acc_g) {
      this.val_acc_g.textContent =
        g && g.x !== null
          ? `${Number(g.x).toFixed(1)} / ${Number(g.y).toFixed(1)} / ${Number(g.z).toFixed(1)}`
          : "No disponible";
    }
    if (this.val_acc_vert) {
      this.val_acc_vert.textContent =
        evaluacion_shake.a_vertical_mundo !== null
          ? `${evaluacion_shake.a_vertical_mundo >= 0 ? "+" : ""}${evaluacion_shake.a_vertical_mundo.toFixed(2)} m/s²`
          : "Deshabilitada";
    }

    if (this.acc_source_badge) {
      if (evaluacion_shake.fuente === "acceleration") {
        this.acc_source_badge.className = "badge bg-success";
        this.acc_source_badge.textContent = "Lineal real";
      } else if (evaluacion_shake.fuente === "gravedad_estimada") {
        this.acc_source_badge.className = "badge bg-info text-dark";
        this.acc_source_badge.textContent = "Gravedad estimada";
      } else {
        this.acc_source_badge.className = "badge bg-danger";
        this.acc_source_badge.textContent = "Sin aceleración lineal";
      }
    }

    if (this.shake_status_badge) {
      if (!evaluacion_shake.fiable) {
        this.shake_status_badge.className = "badge bg-danger";
        this.shake_status_badge.textContent = "Sacudida deshabilitada (usa botones)";
      } else if (evaluacion_shake.bloqueado) {
        this.shake_status_badge.className = "badge bg-info text-dark";
        this.shake_status_badge.textContent = "Sacudida: bloqueo 800 ms";
      } else if (evaluacion_shake.en_reconocimiento) {
        this.shake_status_badge.className = "badge bg-warning text-dark";
        this.shake_status_badge.textContent = "Sacudida: verificando frenado";
      } else {
        this.shake_status_badge.className = "badge bg-dark border border-secondary";
        this.shake_status_badge.textContent = "Sacudida: lista";
      }
    }

    // Resaltar botones de respaldo Subir/Bajar brazo cuando el acelerómetro lineal no es fiable
    const botones_brazo = document.querySelectorAll(".tactile-arm-btn");
    botones_brazo.forEach((btn) => btn.classList.toggle("is-fallback-highlight", !evaluacion_shake.fiable));
    if (this.fallback_arm_note) {
      this.fallback_arm_note.textContent = evaluacion_shake.fiable
        ? "Mecanismos auxiliares"
        : "Sacudida no fiable: usa Subir / Bajar brazo aquí";
    }
  }

  actualizar_progreso_estabilidad(porcentaje, simbolo = null) {
    const pct = Math.max(0, Math.min(100, Number(porcentaje) || 0));
    if (this.stability_bar) {
      this.stability_bar.style.width = `${pct}%`;
      this.stability_bar.setAttribute("aria-valuenow", String(pct));
    }
    if (this.stability_pct) {
      this.stability_pct.textContent = simbolo ? `${pct}%` : "0%";
    }
    this._actualizar_hud(pct, simbolo);
  }

  _actualizar_hud(pct, simbolo) {
    if (!this.sensor_hud || !this.sensor_stage) return;

    if (!simbolo || simbolo === "NEUTRAL") {
      if (!simbolo) {
        this.sensor_hud.classList.add("is-hidden");
        this.sensor_stage.dataset.hudState = "idle";
      } else {
        this.sensor_hud.classList.remove("is-hidden");
        this.sensor_stage.dataset.hudState = "stop";
        if (this.hud_action_icon) this.hud_action_icon.className = "bi bi-octagon-fill hud-action-icon";
        if (this.hud_action_title) this.hud_action_title.textContent = "Detener";
        if (this.hud_action_sub) this.hud_action_sub.textContent = "Neutral";
        if (this.hud_ring_progress) this.hud_ring_progress.style.strokeDashoffset = "0";
      }
      return;
    }

    const iconos = {
      INCLINAR_ADELANTE: "bi-arrow-up-circle-fill",
      INCLINAR_ATRAS: "bi-arrow-down-circle-fill",
      INCLINAR_IZQUIERDA: "bi-arrow-left-circle-fill",
      INCLINAR_DERECHA: "bi-arrow-right-circle-fill",
      ROTAR_CABINA_IZQ: "bi-arrow-counterclockwise",
      ROTAR_CABINA_DER: "bi-arrow-clockwise",
      SACUDIDA_ARRIBA: "bi-chevron-double-up",
      SACUDIDA_ABAJO: "bi-chevron-double-down",
      RECONOCIENDO_SACUDIDA: "bi-activity",
      CONFLICTO_EJES: "bi-exclamation-octagon-fill",
      DATOS_INVALIDOS: "bi-exclamation-triangle-fill",
      DATOS_ATRASADOS: "bi-exclamation-triangle-fill",
      DETENER_PRIORITARIO: "bi-octagon-fill",
      TACTIL_10: "bi-volume-up-fill",
      TACTIL_11: "bi-lightbulb-fill",
      TACTIL_5: "bi-chevron-double-down",
      TACTIL_6: "bi-chevron-double-up",
      TACTIL_13: "bi-arrow-counterclockwise",
      TACTIL_14: "bi-arrow-clockwise",
      TACTIL_15: "bi-arrow-repeat"
    };

    const es_stop =
      simbolo === "CONFLICTO_EJES" ||
      simbolo === "DATOS_INVALIDOS" ||
      simbolo === "DATOS_ATRASADOS" ||
      simbolo === "DETENER_PRIORITARIO";
    const confirmado = pct >= 100 && !es_stop && simbolo !== "TRANSICION" && simbolo !== "RECONOCIENDO_SACUDIDA";

    this.sensor_hud.classList.remove("is-hidden");
    this.sensor_stage.dataset.hudState = es_stop ? "stop" : confirmado ? "confirmed" : "tracking";

    if (this.hud_ring_progress) {
      const circ = 113.1;
      const prog = es_stop ? 100 : pct;
      this.hud_ring_progress.style.strokeDashoffset = String((circ - (prog / 100) * circ).toFixed(1));
    }
    if (this.hud_action_icon) {
      this.hud_action_icon.className = `bi ${iconos[simbolo] || "bi-phone"} hud-action-icon`;
    }
    if (this.hud_action_title) {
      this.hud_action_title.textContent = nombre_amigable_simbolo(simbolo);
    }
    if (this.hud_action_sub) {
      this.hud_action_sub.textContent = es_stop ? "Seguro" : confirmado ? "Activo" : `${pct}%`;
    }
  }

  mostrar_comando_solicitado(info) {
    if (!info) return;
    if (this.stage_req_cmd) {
      this.stage_req_cmd.textContent = formatear_nombre_legible(info.nombre, info.codigo);
    }
    if (this.stage_req_meta) {
      const modo_txt =
        info.modo === "LOCAL"
          ? "Prueba local"
          : info.modo === "DESARMADO"
          ? "Envío desactivado"
          : "Enviado a AWS";
      this.stage_req_meta.textContent = `${modo_txt} · ${formatear_hora_local()}`;
    }
    if (String(info.simbolo || "").startsWith("TACTIL_")) {
      const btn = document.querySelector(`[data-tactile-code="${info.codigo}"]`);
      if (btn) {
        btn.classList.add("is-pressed-ok");
        setTimeout(() => btn.classList.remove("is-pressed-ok"), 450);
      }
      this._actualizar_hud(100, info.simbolo);
      if (this.hud_action_sub) {
        this.hud_action_sub.textContent =
          info.modo === "DESARMADO"
            ? "Activa Enviar a AWS"
            : info.modo === "LOCAL"
            ? "Local"
            : "Enviado";
      }
    }
    this._resaltar_fila_gesto(info.simbolo, info.codigo);
  }

  mostrar_aceptacion_http(info) {
    if (!info) return;
    const nom = formatear_nombre_legible(info.comando, info.codigo);
    if (this.stage_http_status) {
      if (info.modo === "LOCAL") {
        this.stage_http_status.textContent = `Simulado · ${nom}`;
      } else if (info.modo === "ERROR") {
        this.stage_http_status.textContent = "Error HTTP";
      } else {
        this.stage_http_status.textContent = `HTTP ${info.http_status || 201} · ${nom}`;
      }
    }
    if (this.stage_http_meta) {
      if (info.modo === "LOCAL") {
        this.stage_http_meta.textContent = `Modo local (sin red) · ${formatear_hora_local()}`;
      } else if (info.modo === "ERROR") {
        this.stage_http_meta.textContent = String(info.detalle || "Error de envío");
      } else {
        this.stage_http_meta.textContent = `Aceptado por API (no implica ejecución física) · ${formatear_hora_local(info.fecha_hora)}`;
      }
    }
  }

  mostrar_evento_wss(payload) {
    if (!payload || typeof payload !== "object") return;
    const ev = String(payload.evento || "mensaje");
    const datos = payload.datos && typeof payload.datos === "object" ? payload.datos : payload;
    const ts = formatear_hora_local(payload.timestamp || datos.fecha_hora);

    if (this.stage_wss_event && this.stage_wss_meta) {
      if (ev === "estado_inicial") {
        const est = payload.estado || datos.estado || {};
        this.stage_wss_event.textContent = formatear_nombre_legible(est.comando || "Detener", est.codigo ?? 9);
        this.stage_wss_meta.textContent = `Estado inicial WSS · ${ts}`;
      } else if (ev === "movimiento_individual") {
        const cod = datos.codigo ?? payload.codigo ?? null;
        this.stage_wss_event.textContent = formatear_nombre_legible(datos.comando || payload.comando, cod);
        this.stage_wss_meta.textContent = `Evento WSS recibido (cód ${cod ?? "?"}) · ${ts}`;
      } else {
        this.stage_wss_event.textContent = formatear_nombre_legible(ev);
        this.stage_wss_meta.textContent = `Evento '${ev}' · ${ts}`;
      }
    }
  }

  renderizar_tabla_leyenda() {
    if (!this.sensor_legend_tbody) return;
    this.sensor_legend_tbody.innerHTML = "";

    for (const item of Object.values(config.mapa_gestos)) {
      const tr = document.createElement("tr");
      tr.dataset.simbolo = item.simbolo;
      tr.dataset.codigo = String(item.codigo);

      const td_icon = document.createElement("td");
      td_icon.className = "text-center align-middle";
      td_icon.appendChild(this._crear_svg_sensor(item.simbolo));

      const td_mov = document.createElement("td");
      td_mov.className = "small";
      const strong = document.createElement("div");
      strong.className = "fw-bold text-light";
      strong.textContent = `${item.etiqueta} (cód ${item.codigo})`;
      const sub = document.createElement("div");
      sub.className = "text-secondary";
      sub.style.fontSize = "0.69rem";
      sub.textContent = item.postura_corta;
      td_mov.appendChild(strong);
      td_mov.appendChild(sub);

      const td_eje = document.createElement("td");
      td_eje.className = "text-end";
      const badge = document.createElement("span");
      badge.className = item.es_prioritario
        ? "badge bg-danger"
        : item.eje.includes("Alpha")
        ? "badge bg-info text-dark"
        : item.eje.includes("Aceleración")
        ? "badge bg-success"
        : "badge retro-badge-gold";
      badge.textContent = item.eje;
      td_eje.appendChild(badge);

      tr.appendChild(td_icon);
      tr.appendChild(td_mov);
      tr.appendChild(td_eje);
      this.sensor_legend_tbody.appendChild(tr);
    }
  }

  _crear_svg_sensor(simbolo) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("width", "40");
    svg.setAttribute("height", "40");
    svg.setAttribute("class", "gesture-svg-icon");
    svg.setAttribute("aria-hidden", "true");

    const add = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      svg.appendChild(el);
      return el;
    };

    add("rect", { x: 2, y: 2, width: 60, height: 60, rx: 10, fill: "#14151a", stroke: "#3a3d4a", "stroke-width": 2 });

    const color =
      simbolo === "NEUTRAL"
        ? "#df4b52"
        : simbolo.startsWith("SACUDIDA")
        ? "#63e6be"
        : simbolo.startsWith("ROTAR")
        ? "#74c0fc"
        : "#ffd873";

    const rot =
      simbolo === "INCLINAR_IZQUIERDA"
        ? -24
        : simbolo === "INCLINAR_DERECHA"
        ? 24
        : simbolo === "ROTAR_CABINA_IZQ"
        ? -35
        : simbolo === "ROTAR_CABINA_DER"
        ? 35
        : 0;

    const sy = simbolo === "INCLINAR_ADELANTE" ? 0.72 : simbolo === "INCLINAR_ATRAS" ? 0.85 : 1;

    add("rect", {
      x: 21,
      y: 15,
      width: 22,
      height: 34,
      rx: 4,
      fill: "#232530",
      stroke: color,
      "stroke-width": 2.4,
      transform: `rotate(${rot} 32 32) scale(1 ${sy}) translate(0 ${sy < 1 ? 4 : 0})`
    });

    if (simbolo === "INCLINAR_ADELANTE" || simbolo === "SACUDIDA_ARRIBA") {
      add("path", { d: "M 32 6 L 26 13 L 38 13 Z", fill: color });
    } else if (simbolo === "INCLINAR_ATRAS" || simbolo === "SACUDIDA_ABAJO") {
      add("path", { d: "M 32 58 L 26 51 L 38 51 Z", fill: color });
    } else if (simbolo === "INCLINAR_IZQUIERDA" || simbolo === "ROTAR_CABINA_IZQ") {
      add("path", { d: "M 7 32 L 14 26 L 14 38 Z", fill: color });
    } else if (simbolo === "INCLINAR_DERECHA" || simbolo === "ROTAR_CABINA_DER") {
      add("path", { d: "M 57 32 L 50 26 L 50 38 Z", fill: color });
    } else if (simbolo === "NEUTRAL") {
      add("circle", { cx: 32, cy: 32, r: 5, fill: color });
    }

    return svg;
  }

  _resaltar_fila_gesto(simbolo, codigo) {
    if (!this.sensor_legend_tbody) return;
    const filas = this.sensor_legend_tbody.querySelectorAll("tr");
    filas.forEach((tr) => {
      const coincide =
        tr.dataset.simbolo === simbolo ||
        (simbolo === "DETENER_PRIORITARIO" && Number(tr.dataset.codigo) === Number(codigo));
      tr.classList.toggle("row-gesture-active", coincide);
    });
  }

  registrar_consola(tipo, mensaje) {
    if (!this.console_log_list) return;
    const li = document.createElement("div");
    li.className = "console-entry";

    const span_hora = document.createElement("span");
    span_hora.className = "console-time";
    span_hora.textContent = `[${formatear_hora_local()}]`;

    const span_tipo = document.createElement("span");
    span_tipo.className = `console-tag tag-${String(tipo || "INFO").toLowerCase()}`;
    span_tipo.textContent = String(tipo || "INFO").toUpperCase();

    const span_msg = document.createElement("span");
    span_msg.className = "console-msg";
    span_msg.textContent = String(mensaje ?? "");

    li.appendChild(span_hora);
    li.appendChild(span_tipo);
    li.appendChild(span_msg);

    this.console_log_list.prepend(li);
    while (this.console_log_list.children.length > this.max_log_items) {
      this.console_log_list.removeChild(this.console_log_list.lastChild);
    }
  }

  limpiar_consola() {
    if (!this.console_log_list) return;
    this.console_log_list.innerHTML = "";
    this.registrar_consola("INFO", "Consola de eventos reiniciada.");
  }
}

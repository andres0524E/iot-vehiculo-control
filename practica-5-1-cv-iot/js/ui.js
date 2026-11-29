/**
 * Gestor de Interfaz de Usuario (UI) con sanitización textContent (Puntos 3.1–3.5, 6.1, 10.4, 165).
 *
 * Responsabilidad única:
 * - Actualizar de forma segura (mediante textContent, jamás innerHTML con datos remotos)
 *   los 4 indicadores de conectividad (Cámara, WebSocket WSS, API AWS, Amazon RDS),
 *   el estado del sistema (DESARMADO, LOCAL, ARMADO, ENVIANDO, ERROR),
 *   las tarjetas de telemetría bimanual, el comando solicitado, la aceptación HTTP,
 *   el último evento WSS y la consola acotada con marca de tiempo.
 */
import { config } from "./config.js";

const SIGLAS = new Set(["LED", "LEDS", "WSS", "AWS", "RDS", "HTTP", "API", "CV", "IOT"]);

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
  13: "Giro 90° izquierda",
  14: "Giro 90° derecha",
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
  if (!simbolo || simbolo === "SIN_MANOS" || simbolo === "SIN_MANO") return "Sin manos";
  if (simbolo === "AMBIGUO") return "En pausa";
  if (simbolo === "CONFLICTO_BIMANUAL") return "Detener (ambas manos)";
  if (simbolo === "DETENER_PRIORITARIO") return "Detener";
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

    // 4 Lámparas de estado independientes: Cámara, WSS, API AWS, Amazon RDS
    this.ind_cam = document.getElementById("ind-cam");
    this.ind_cam_icon = document.getElementById("ind-cam-icon");
    this.ind_cam_text = document.getElementById("ind-cam-text");

    this.ind_ws = document.getElementById("ind-ws");
    this.ind_ws_icon = document.getElementById("ind-ws-icon");
    this.ind_ws_text = document.getElementById("ind-ws-text");

    this.ind_api = document.getElementById("ind-api");
    this.ind_api_icon = document.getElementById("ind-api-icon");
    this.ind_api_text = document.getElementById("ind-api-text");

    this.ind_rds = document.getElementById("ind-rds");
    this.ind_rds_icon = document.getElementById("ind-rds-icon");
    this.ind_rds_text = document.getElementById("ind-rds-text");

    // Estado del sistema (DESARMADO, LOCAL, ARMADO, ENVIANDO, ERROR)
    this.sys_state_badge = document.getElementById("sys-state-badge");
    this.sys_state_detail = document.getElementById("sys-state-detail");
    this.fps_badge = document.getElementById("cv-fps-badge");
    this.model_status_badge = document.getElementById("cv-model-badge");

    // Etiquetas de mano izquierda y derecha
    this.left_hand_status = document.getElementById("left-hand-status");
    this.left_hand_metrics = document.getElementById("left-hand-metrics");
    this.right_hand_status = document.getElementById("right-hand-status");
    this.right_hand_metrics = document.getElementById("right-hand-metrics");

    // Pipeline de 4 etapas (Gesto -> Solicitud -> Aceptación HTTP -> Evento WSS)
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

    // Controles e interruptores
    this.btn_toggle_camera = document.getElementById("btn-toggle-camera");
    this.btn_calibrate = document.getElementById("btn-calibrate");
    this.switch_local_mode = document.getElementById("switch-local-mode");
    this.switch_arm_send = document.getElementById("switch-arm-send");
    this.btn_emergency_stop = document.getElementById("btn-emergency-stop");

    // Tabla de leyenda de gestos y consola acotada
    this.gesture_legend_tbody = document.getElementById("gesture-legend-tbody");
    this.console_log_list = document.getElementById("cv-console-log");
    this.max_log_items = 45;

    // HUD animado sobre la pantalla de la cámara
    this.video_stage = document.getElementById("video-stage");
    this.camera_hud = document.getElementById("camera-hud");
    this.hud_ring_progress = document.getElementById("hud-ring-progress");
    this.hud_action_icon = document.getElementById("hud-action-icon");
    this.hud_action_title = document.getElementById("hud-action-title");
    this.hud_action_sub = document.getElementById("hud-action-sub");
    this._hud_ultimo_confirmado = null;
    this._hud_pulse_timer = null;
  }

  actualizar_datos_vehiculo(vehiculo) {
    if (!vehiculo) return;
    const raw = String(vehiculo.nombre || config.nombre_vehiculo_default);
    const limpio = raw.toLowerCase().includes("excavadora") ? "Excavator 3000" : raw;
    if (this.el_vehicle_name) {
      this.el_vehicle_name.textContent = limpio;
    }
    if (this.el_vehicle_meta) {
      this.el_vehicle_meta.textContent = "Control por gestos con cámara · Visión por computadora";
    }
  }

  actualizar_indicador_camara(estado, texto) {
    const mapa_estado = {
      active: "online",
      loading: "connecting",
      stopped: "neutral",
      error: "offline"
    };
    this._aplicar_estilo_indicador(
      this.ind_cam,
      this.ind_cam_icon,
      this.ind_cam_text,
      mapa_estado[estado] || "neutral",
      texto,
      {
        online: "bi-camera-video-fill",
        connecting: "bi-arrow-repeat",
        neutral: "bi-camera-video-off",
        offline: "bi-exclamation-triangle-fill"
      }
    );

    if (this.btn_toggle_camera) {
      const activa = estado === "active";
      this.btn_toggle_camera.className = activa
        ? "btn btn-sm btn-outline-danger fw-bold"
        : "btn btn-sm btn-warning text-dark fw-bold";
      this.btn_toggle_camera.innerHTML = activa
        ? '<i class="bi bi-camera-video-off-fill" aria-hidden="true"></i> <span>Cerrar Cámara</span>'
        : '<i class="bi bi-camera-video-fill" aria-hidden="true"></i> <span>Iniciar Cámara</span>';
    }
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
    } else if (estado === "connecting") {
      card.classList.add("status-warning");
      icon_el.className = `bi ${iconos.connecting} status-icon`;
    } else if (estado === "neutral") {
      card.classList.add("status-neutral");
      icon_el.className = `bi ${iconos.neutral} status-icon`;
    } else {
      card.classList.add("status-offline");
      icon_el.className = `bi ${iconos.offline} status-icon`;
    }
    text_el.textContent = String(texto ?? "");
  }

  actualizar_estado_modelo(estado, _texto) {
    if (!this.model_status_badge) return;
    if (estado === "loading") {
      this.model_status_badge.className = "badge bg-warning text-dark";
      this.model_status_badge.textContent = "Cargando detector...";
      return;
    }
    if (estado === "error") {
      this.model_status_badge.className = "badge bg-danger";
      this.model_status_badge.textContent = "Error al cargar";
      return;
    }
    this.model_status_badge.className = "badge bg-secondary d-none";
    this.model_status_badge.textContent = "";
  }

  actualizar_fps(fps) {
    if (!this.fps_badge) return;
    this.fps_badge.textContent = `${Number(fps) || 0} FPS`;
  }

  actualizar_estado_sistema(estado, detalle, flags = {}) {
    if (this.sys_state_badge) {
      const mapa_clases = {
        DESARMADO: "badge bg-secondary",
        LOCAL: "badge bg-info text-dark",
        ARMADO: "badge bg-success",
        ENVIANDO: "badge bg-warning text-dark",
        ERROR: "badge bg-danger"
      };
      this.sys_state_badge.className = mapa_clases[estado] || "badge bg-secondary";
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
  }

  actualizar_telemetria_manos(evaluacion_bimanual) {
    const izq = evaluacion_bimanual?.manos?.Left || null;
    const der = evaluacion_bimanual?.manos?.Right || null;

    if (this.left_hand_status && this.left_hand_metrics) {
      if (!izq) {
        this.left_hand_status.textContent = "No visible";
        this.left_hand_status.className = "badge bg-secondary";
        this.left_hand_metrics.textContent = "Muestra tu mano izquierda";
      } else {
        this.left_hand_status.textContent = nombre_amigable_simbolo(izq.simbolo);
        this.left_hand_status.className = izq.ambiguo
          ? "badge bg-warning text-dark"
          : "badge retro-badge-gold";
        const m = izq.metricas || {};
        this.left_hand_metrics.textContent = `Inclinación: ${m.inclinacion_deg ?? 0}° · ${m.dedos_extendidos ?? 0} dedos`;
      }
    }

    if (this.right_hand_status && this.right_hand_metrics) {
      if (!der) {
        this.right_hand_status.textContent = "No visible";
        this.right_hand_status.className = "badge bg-secondary";
        this.right_hand_metrics.textContent = "Muestra tu mano derecha";
      } else {
        this.right_hand_status.textContent = nombre_amigable_simbolo(der.simbolo);
        this.right_hand_status.className = der.ambiguo
          ? "badge bg-warning text-dark"
          : "badge bg-success";
        const m = der.metricas || {};
        this.right_hand_metrics.textContent = `${m.dedos_extendidos ?? 0} dedos extendidos`;
      }
    }

    // Etapa 1: Gesto detectado en lenguaje claro
    if (this.stage_gesture_name && this.stage_gesture_meta) {
      const etiqueta = nombre_amigable_simbolo(evaluacion_bimanual?.simbolo);
      this.stage_gesture_name.textContent = etiqueta;
      if (evaluacion_bimanual?.simbolo === "SIN_MANOS") {
        this.stage_gesture_meta.textContent = "Coloca una mano frente a la cámara";
      } else if (evaluacion_bimanual?.conflicto) {
        this.stage_gesture_meta.textContent = "Usa solo una mano a la vez";
      } else {
        const postura = config.mapa_gestos[evaluacion_bimanual?.simbolo]?.postura_corta;
        this.stage_gesture_meta.textContent = postura || "Mantén la postura firme";
      }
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
    this._actualizar_hud_camara(pct, simbolo);
  }

  _actualizar_hud_camara(pct, simbolo) {
    if (!this.camera_hud || !this.video_stage) return;

    if (!simbolo || simbolo === "SIN_MANOS" || simbolo === "SIN_MANO") {
      this.camera_hud.classList.add("is-hidden");
      this.video_stage.dataset.hudState = "idle";
      this._hud_ultimo_confirmado = null;
      return;
    }

    const iconos_por_simbolo = {
      IZQ_AVANZAR: "bi-arrow-up-circle-fill",
      IZQ_RETROCEDER: "bi-arrow-down-circle-fill",
      IZQ_GIRAR_IZQUIERDA: "bi-arrow-counterclockwise",
      IZQ_GIRAR_DERECHA: "bi-arrow-clockwise",
      DER_SUBIR_BRAZO: "bi-chevron-double-up",
      DER_BAJAR_BRAZO: "bi-chevron-double-down",
      DER_PALANCA_IZQ: "bi-arrow-left-circle-fill",
      DER_PALANCA_DER: "bi-arrow-right-circle-fill",
      DER_LED: "bi-lightbulb-fill",
      DER_SONIDO: "bi-volume-up-fill",
      AMBOS_PUNOS: "bi-octagon-fill",
      PUNO_DETENER: "bi-octagon-fill",
      CONFLICTO_BIMANUAL: "bi-exclamation-octagon-fill",
      AMBIGUO: "bi-hourglass-split"
    };

    const es_stop =
      simbolo === "AMBOS_PUNOS" ||
      simbolo === "PUNO_DETENER" ||
      simbolo === "CONFLICTO_BIMANUAL";
    const es_ambiguo = simbolo === "AMBIGUO";
    const confirmado = pct >= 100 && !es_ambiguo;

    this.camera_hud.classList.remove("is-hidden");

    let estado = "tracking";
    if (es_stop) {
      estado = "stop";
    } else if (es_ambiguo) {
      estado = "ambiguous";
    } else if (confirmado) {
      estado = "confirmed";
    }
    this.video_stage.dataset.hudState = estado;

    // Anillo circular SVG (circunferencia = 2 * PI * 18 ≈ 113.1)
    if (this.hud_ring_progress) {
      const circunferencia = 113.1;
      const progreso = es_stop ? 100 : pct;
      const offset = circunferencia - (progreso / 100) * circunferencia;
      this.hud_ring_progress.style.strokeDashoffset = String(offset.toFixed(1));
    }

    if (this.hud_action_icon) {
      const ic = iconos_por_simbolo[simbolo] || "bi-hand-index-thumb";
      this.hud_action_icon.className = `bi ${ic} hud-action-icon`;
    }

    if (this.hud_action_title) {
      this.hud_action_title.textContent = nombre_amigable_simbolo(simbolo);
    }

    if (this.hud_action_sub) {
      if (es_stop) {
        this.hud_action_sub.textContent =
          simbolo === "CONFLICTO_BIMANUAL" ? "Solo una mano" : "En pausa";
      } else if (es_ambiguo) {
        this.hud_action_sub.textContent = "Ajusta postura";
      } else if (confirmado) {
        this.hud_action_sub.textContent = "Listo";
      } else {
        this.hud_action_sub.textContent = `${pct}%`;
      }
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
    this._resaltar_fila_gesto(info.simbolo, info.codigo);
  }

  mostrar_aceptacion_http(info) {
    if (!info) return;
    const nom = formatear_nombre_legible(info.comando, info.codigo);
    if (this.stage_http_status) {
      if (info.modo === "LOCAL") {
        this.stage_http_status.textContent = `Simulado · ${nom}`;
      } else if (info.modo === "ERROR") {
        this.stage_http_status.textContent = "Sin respuesta del servidor";
      } else {
        this.stage_http_status.textContent = `Recibido · ${nom}`;
      }
    }
    if (this.stage_http_meta) {
      if (info.modo === "LOCAL") {
        this.stage_http_meta.textContent = `Modo prueba local · ${formatear_hora_local()}`;
      } else if (info.modo === "ERROR") {
        this.stage_http_meta.textContent = `Envío desactivado por seguridad · ${formatear_hora_local()}`;
      } else {
        this.stage_http_meta.textContent = `Aceptado por el servidor · ${formatear_hora_local(info.fecha_hora)}`;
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
        const cmd_nom = formatear_nombre_legible(est.comando || "Detener", est.codigo ?? 9);
        this.stage_wss_event.textContent = cmd_nom;
        this.stage_wss_meta.textContent = `Conectado en tiempo real · ${ts}`;
      } else if (ev === "movimiento_individual") {
        const cod = datos.codigo ?? payload.codigo ?? null;
        const cmd_nom = formatear_nombre_legible(datos.comando || payload.comando || "Movimiento", cod);
        this.stage_wss_event.textContent = cmd_nom;
        this.stage_wss_meta.textContent = `Confirmado en vivo · ${ts}`;
      } else {
        this.stage_wss_event.textContent = formatear_nombre_legible(ev);
        this.stage_wss_meta.textContent = `Actualizado · ${ts}`;
      }
    }
  }

  renderizar_tabla_leyenda_gestos(catalogo = []) {
    if (!this.gesture_legend_tbody) return;
    this.gesture_legend_tbody.innerHTML = "";

    const entradas = Object.values(config.mapa_gestos);

    for (const item of entradas) {
      const tr = document.createElement("tr");
      tr.dataset.simbolo = item.simbolo;
      tr.dataset.codigo = String(item.codigo);

      const td_ilust = document.createElement("td");
      td_ilust.className = "text-center align-middle";
      td_ilust.appendChild(this._crear_ilustracion_gesto(item.simbolo));

      const td_mov = document.createElement("td");
      td_mov.className = "small";
      const strong = document.createElement("div");
      strong.className = "fw-bold text-light";
      strong.textContent = item.etiqueta;
      const sub = document.createElement("div");
      sub.className = "text-secondary";
      sub.style.fontSize = "0.7rem";
      sub.textContent = item.postura_corta || "";
      td_mov.appendChild(strong);
      td_mov.appendChild(sub);

      const td_mano = document.createElement("td");
      td_mano.className = "text-end";
      const badge = document.createElement("span");
      badge.className =
        item.mano === "Izquierda"
          ? "badge retro-badge-gold"
          : item.mano === "Derecha"
          ? "badge bg-success"
          : "badge bg-danger";
      badge.textContent = item.mano;
      td_mano.appendChild(badge);

      tr.appendChild(td_ilust);
      tr.appendChild(td_mov);
      tr.appendChild(td_mano);
      this.gesture_legend_tbody.appendChild(tr);
    }
  }

  /**
   * Genera una ilustración SVG clara y minimalista de la postura exacta de la mano para cada gesto.
   */
  _crear_ilustracion_gesto(simbolo) {
    const svg_ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svg_ns, "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("width", "44");
    svg.setAttribute("height", "44");
    svg.setAttribute("class", "gesture-svg-icon");
    svg.setAttribute("aria-hidden", "true");

    const add = (tag, attrs) => {
      const el = document.createElementNS(svg_ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      svg.appendChild(el);
      return el;
    };

    // Fondo oscuro redondeado
    add("rect", { x: 2, y: 2, width: 60, height: 60, rx: 10, fill: "#14151a", stroke: "#3a3d4a", "stroke-width": 2 });

    const dibujar_mano = (opts) => {
      const g = add("g", {
        transform: `translate(${opts.tx ?? 32}, ${opts.ty ?? 42}) rotate(${opts.rot ?? 0}) scale(${opts.scale ?? 1})`
      });
      const gAdd = (tag, attrs) => {
        const el = document.createElementNS(svg_ns, tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
        g.appendChild(el);
      };

      const color = opts.color || "#ffd873";
      const dim = "#3b3e4c";

      // Palma
      gAdd("rect", { x: -11, y: -12, width: 22, height: 18, rx: 6, fill: color, stroke: "#18191f", "stroke-width": 1.6 });

      // Dedos: índice, medio, anular, meñique
      const dedos = [
        { k: "indice", x: -9, w: 4.4, h: 17 },
        { k: "medio", x: -3.2, w: 4.4, h: 19 },
        { k: "anular", x: 2.6, w: 4.4, h: 17 },
        { k: "menique", x: 8.2, w: 4, h: 13.5 }
      ];

      for (const d of dedos) {
        const ext = Boolean(opts[d.k]);
        if (ext) {
          gAdd("rect", {
            x: d.x,
            y: -12 - d.h + 2,
            width: d.w,
            height: d.h,
            rx: 2.2,
            fill: color,
            stroke: "#18191f",
            "stroke-width": 1.3
          });
        } else {
          // Dedo doblado/plegado
          gAdd("rect", {
            x: d.x,
            y: -13,
            width: d.w,
            height: 7,
            rx: 2,
            fill: dim,
            stroke: "#18191f",
            "stroke-width": 1.2
          });
        }
      }

      // Pulgar
      if (opts.pellizco) {
        // Pulgar e índice formando círculo/pellizco (4-8)
        gAdd("path", {
          d: "M -11 -4 Q -18 -14 -8 -20",
          fill: "none",
          stroke: color,
          "stroke-width": 4.2,
          "stroke-linecap": "round"
        });
        gAdd("circle", { cx: -7, cy: -20, r: 3.4, fill: "#ffffff", stroke: "#e89b14", "stroke-width": 1.8 });
      } else if (opts.pulgar) {
        gAdd("rect", {
          x: -20,
          y: -10,
          width: 11,
          height: 4.6,
          rx: 2.3,
          transform: "rotate(-22 -11 -8)",
          fill: color,
          stroke: "#18191f",
          "stroke-width": 1.3
        });
      } else {
        gAdd("rect", {
          x: -11,
          y: -8,
          width: 10,
          height: 4.5,
          rx: 2.2,
          fill: dim,
          stroke: "#18191f",
          "stroke-width": 1.2
        });
      }
    };

    switch (simbolo) {
      case "AMBOS_PUNOS":
        dibujar_mano({ tx: 21, ty: 40, scale: 0.72, color: "#df4b52" });
        dibujar_mano({ tx: 43, ty: 40, scale: 0.72, color: "#df4b52" });
        break;
      case "PUNO_DETENER":
        dibujar_mano({ tx: 32, ty: 42, scale: 0.95, color: "#df4b52" });
        break;
      case "IZQ_AVANZAR":
        dibujar_mano({ tx: 32, ty: 45, scale: 0.9, color: "#ffd873", pulgar: true, indice: true, medio: true, anular: true, menique: true });
        add("path", { d: "M 32 7 L 27 13 L 37 13 Z", fill: "#ffd873" });
        break;
      case "IZQ_RETROCEDER":
        dibujar_mano({ tx: 34, ty: 44, scale: 0.92, color: "#ffd873", pulgar: true, indice: true });
        add("path", { d: "M 52 55 L 47 49 L 57 49 Z", fill: "#ffd873" });
        break;
      case "IZQ_GIRAR_IZQUIERDA":
        dibujar_mano({ tx: 35, ty: 45, rot: -26, scale: 0.88, color: "#ffd873", pulgar: true, indice: true, medio: true, anular: true, menique: true });
        add("path", { d: "M 9 18 L 15 13 L 15 23 Z", fill: "#ffd873" });
        break;
      case "IZQ_GIRAR_DERECHA":
        dibujar_mano({ tx: 29, ty: 45, rot: 26, scale: 0.88, color: "#ffd873", pulgar: true, indice: true, medio: true, anular: true, menique: true });
        add("path", { d: "M 55 18 L 49 13 L 49 23 Z", fill: "#ffd873" });
        break;
      case "DER_SUBIR_BRAZO":
        dibujar_mano({ tx: 32, ty: 44, scale: 0.92, color: "#63e6be", indice: true });
        break;
      case "DER_BAJAR_BRAZO":
        dibujar_mano({ tx: 32, ty: 44, scale: 0.92, color: "#63e6be", indice: true, medio: true });
        break;
      case "DER_PALANCA_IZQ":
        dibujar_mano({ tx: 32, ty: 44, scale: 0.92, color: "#63e6be", indice: true, medio: true, anular: true });
        break;
      case "DER_PALANCA_DER":
        dibujar_mano({ tx: 32, ty: 44, scale: 0.92, color: "#63e6be", indice: true, medio: true, anular: true, menique: true });
        break;
      case "DER_LED":
        dibujar_mano({ tx: 34, ty: 44, scale: 0.92, color: "#63e6be", pellizco: true, medio: true, anular: true, menique: true });
        break;
      case "DER_SONIDO":
        dibujar_mano({ tx: 32, ty: 44, scale: 0.92, color: "#63e6be", pulgar: true, indice: true, medio: true, anular: true, menique: true });
        break;
      default:
        dibujar_mano({ tx: 32, ty: 44, scale: 0.9, color: "#ffd873" });
        break;
    }

    return svg;
  }

  _resaltar_fila_gesto(simbolo, codigo) {
    if (!this.gesture_legend_tbody) return;
    const filas = this.gesture_legend_tbody.querySelectorAll("tr");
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

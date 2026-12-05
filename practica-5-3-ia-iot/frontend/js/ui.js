/**
 * Gestor de Interfaz Segura para Control por Voz IA (Práctica 5.3).
 * Usa exclusivamente textContent para datos remotos/IA (sin innerHTML).
 */
import { config } from "./config.js";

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
  const s = String(texto ?? "").replace(/_/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Desconocido";
}

export function formatear_hora_local(iso = null) {
  try {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return new Date().toLocaleTimeString("es-MX", { hour12: false });
    return d.toLocaleTimeString("es-MX", { hour12: false });
  } catch (_e) {
    return "";
  }
}

export class VoiceUiManager {
  constructor() {
    this.el_vehicle_name = document.getElementById("vehicle-name");
    this.el_vehicle_meta = document.getElementById("vehicle-meta");

    this.ind_ws = document.getElementById("ind-ws");
    this.ind_ws_icon = document.getElementById("ind-ws-icon");
    this.ind_ws_text = document.getElementById("ind-ws-text");

    this.ind_api = document.getElementById("ind-api");
    this.ind_api_icon = document.getElementById("ind-api-icon");
    this.ind_api_text = document.getElementById("ind-api-text");

    this.ind_rds = document.getElementById("ind-rds");
    this.ind_rds_icon = document.getElementById("ind-rds-icon");
    this.ind_rds_text = document.getElementById("ind-rds-text");

    this.ind_ia = document.getElementById("ind-ia");
    this.ind_ia_icon = document.getElementById("ind-ia-icon");
    this.ind_ia_text = document.getElementById("ind-ia-text");

    this.switch_local_mode = document.getElementById("switch-local-mode");
    this.switch_arm_send = document.getElementById("switch-arm-send");
    this.aws_mode_pill = document.getElementById("voice-aws-mode-pill");
    this.switch_wakeword = document.getElementById("switch-wakeword");
    this.switch_manual_confirm = document.getElementById("switch-manual-confirm");
    this.select_provider = document.getElementById("select-provider");
    this.safety_alert = document.getElementById("safety-alert");

    this.btn_listen = document.getElementById("btn-voice-listen");
    this.select_wakeword = document.getElementById("select-wakeword");
    this.live_transcript = document.getElementById("voice-live-transcript");
    this.quick_last_cmd = document.getElementById("voice-quick-last-cmd");
    this.quick_last_meta = document.getElementById("voice-quick-last-meta");
    this.quick_examples = document.getElementById("voice-quick-examples");
    this.input_text = document.getElementById("input-voice-text");
    this.btn_record = document.getElementById("btn-voice-record");
    this.btn_finish = document.getElementById("btn-voice-finish");
    this.btn_cancel_rec = document.getElementById("btn-voice-cancel");
    this.audio_badge = document.getElementById("voice-audio-badge");
    this.waveform_canvas = document.getElementById("voice-waveform");

    this.proposal_card = document.getElementById("proposal-card");
    this.prop_status_badge = document.getElementById("prop-status-badge");
    this.prop_transcription = document.getElementById("prop-transcription");
    this.prop_command_name = document.getElementById("prop-command-name");
    this.prop_code_badge = document.getElementById("prop-code-badge");
    this.prop_duration_badge = document.getElementById("prop-duration-badge");
    this.prop_latency_badge = document.getElementById("prop-latency-badge");
    this.prop_reason = document.getElementById("prop-reason");
    this.prop_json_preview = document.getElementById("prop-json-preview");
    this.manual_actions = document.getElementById("voice-manual-actions");
    this.btn_confirm_prop = document.getElementById("btn-confirm-proposal");
    this.btn_cancel_prop = document.getElementById("btn-cancel-proposal");

    this.sys_state_badge = document.getElementById("sys-state-badge");
    this.sys_state_detail = document.getElementById("sys-state-detail");
    this.stage_ai_text = document.getElementById("stage-ai-text");
    this.stage_ai_meta = document.getElementById("stage-ai-meta");
    this.stage_req_cmd = document.getElementById("stage-req-cmd");
    this.stage_req_meta = document.getElementById("stage-req-meta");
    this.stage_http_status = document.getElementById("stage-http-status");
    this.stage_http_meta = document.getElementById("stage-http-meta");
    this.stage_wss_event = document.getElementById("stage-wss-event");
    this.stage_wss_meta = document.getElementById("stage-wss-meta");

    this.legend_tbody = document.getElementById("voice-legend-tbody");
    this.console_log = document.getElementById("voice-console-log");
    this.max_log_items = 50;

    this.dibujar_onda(null);
  }

  actualizar_datos_vehiculo(vehiculo) {
    if (!vehiculo) return;
    const raw = String(vehiculo.nombre || config.nombre_vehiculo_default);
    if (this.el_vehicle_name) {
      this.el_vehicle_name.textContent = raw.toLowerCase().includes("excavadora") ? "Excavator 3000" : raw;
    }
    if (this.el_vehicle_meta) {
      this.el_vehicle_meta.textContent = "Control por voz IA · Gemini y Groq";
    }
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

  actualizar_indicador_ia(estado, texto) {
    this._aplicar_estilo_indicador(this.ind_ia, this.ind_ia_icon, this.ind_ia_text, estado, texto, {
      online: "bi-stars",
      connecting: "bi-arrow-repeat",
      warning: "bi-cpu",
      neutral: "bi-cpu",
      offline: "bi-exclamation-triangle-fill"
    });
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

  actualizar_estado_audio(estado, texto, grabando = false) {
    if (this.audio_badge) {
      const clases = {
        online: grabando ? "badge bg-danger" : "badge bg-success",
        connecting: "badge bg-warning text-dark",
        warning: "badge bg-warning text-dark",
        offline: "badge bg-danger",
        neutral: "badge bg-secondary"
      };
      this.audio_badge.className = clases[estado] || "badge bg-secondary";
      this.audio_badge.textContent = String(texto || "");
    }
    if (this.btn_record) this.btn_record.disabled = grabando;
    if (this.btn_finish) this.btn_finish.disabled = !grabando;
    if (this.btn_cancel_rec) this.btn_cancel_rec.disabled = !grabando;
  }

  actualizar_estado_escucha(activa, detalle = "") {
    if (this.btn_listen) {
      this.btn_listen.classList.toggle("is-listening", Boolean(activa));
      this.btn_listen.classList.toggle("btn-info", !activa);
      this.btn_listen.classList.toggle("text-dark", !activa);
      this.btn_listen.replaceChildren();
      const icon = document.createElement("i");
      icon.className = activa ? "bi bi-mic-mute-fill" : "bi bi-ear-fill";
      icon.setAttribute("aria-hidden", "true");
      this.btn_listen.appendChild(icon);
      this.btn_listen.appendChild(
        document.createTextNode(activa ? " Desactivar micrófono" : " Activar micrófono")
      );
    }
    if (!activa && this.live_transcript) {
      this.live_transcript.classList.remove("is-awake");
    }
    if (detalle && this.live_transcript) {
      this.live_transcript.textContent = String(detalle);
    }
  }

  actualizar_estado_despierto(despierto, etiqueta = "Gemi") {
    if (!this.live_transcript) return;
    this.live_transcript.classList.toggle("is-awake", Boolean(despierto));
    if (despierto) {
      this.live_transcript.textContent = `Te escucho ("${etiqueta}")... di tu orden ahora`;
    }
  }

  actualizar_transcripcion_viva(texto) {
    if (this.live_transcript) {
      this.live_transcript.textContent = String(texto || "");
    }
  }

  actualizar_ejemplos_palabra(etiqueta = "Gemi") {
    const et = String(etiqueta || "Gemi");
    if (this.input_text) {
      this.input_text.placeholder = `Ej: ${et}, ve a la dirección contraria de adelante`;
    }
    if (!this.quick_examples) return;
    const filas = [
      [`"${et}, avanza"`, "mueve hacia adelante"],
      [`"${et}, ve a la dirección contraria de adelante"`, "retrocede"],
      [`"${et}, detente"`, "detiene la excavadora"]
    ];
    this.quick_examples.replaceChildren();
    filas.forEach(([frase, desc]) => {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = frase;
      li.appendChild(strong);
      li.appendChild(document.createTextNode(` — ${desc}`));
      this.quick_examples.appendChild(li);
    });
  }

  dibujar_onda(samples = null) {
    const canvas = this.waveform_canvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#101217";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(247, 184, 60, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (!samples || !samples.length) {
      ctx.fillStyle = "rgba(182, 189, 206, 0.55)";
      ctx.font = "12px monospace";
      ctx.textAlign = "center";
      ctx.fillText("Onda de audio en espera (pulsa Grabar para hablar)", w / 2, h / 2 + 4);
      return;
    }

    ctx.strokeStyle = "#a6e35e";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    const step = w / samples.length;
    for (let i = 0; i < samples.length; i += 1) {
      const v = samples[i] / 128.0;
      const y = (v * h) / 2;
      const x = i * step;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  actualizar_estado_sistema(estado, detalle, flags = {}) {
    if (this.sys_state_badge) {
      const clases = {
        DESARMADO: "badge bg-secondary",
        GRABANDO: "badge bg-danger",
        INTERPRETANDO: "badge bg-warning text-dark",
        PROPUESTA: "badge bg-info text-dark",
        CONFIRMADO: "badge bg-success",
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
      if (flags.armado) this.mostrar_alerta_seguridad("");
    }
    if (this.aws_mode_pill) {
      const en_aws = Boolean(flags.armado && !flags.modo_local);
      this.aws_mode_pill.className = en_aws ? "badge bg-success" : "badge bg-warning text-dark";
      this.aws_mode_pill.textContent = en_aws
        ? "AWS activo (mueve el carrito)"
        : "Modo Local (no mueve el carrito)";
    }
  }

  establecer_confirmacion_manual(manual = false) {
    if (this.manual_actions) {
      this.manual_actions.classList.toggle("d-none", !manual);
    }
  }

  mostrar_orden_ejecutada(propuesta, es_remoto = false, ok = true) {
    if (!this.proposal_card || !propuesta) return;
    const nom = formatear_nombre_legible(propuesta.nombre_comando, propuesta.codigo);
    this.proposal_card.dataset.state = ok ? "valid" : "rejected";
    if (this.prop_transcription) {
      this.prop_transcription.textContent = propuesta.transcripcion ? `"${propuesta.transcripcion}"` : "---";
    }
    if (this.prop_command_name) {
      this.prop_command_name.textContent = nom;
    }
    if (this.prop_status_badge) {
      if (!ok) {
        this.prop_status_badge.className = "badge bg-danger";
        this.prop_status_badge.textContent = "Error al enviar";
      } else if (es_remoto) {
        this.prop_status_badge.className = "badge bg-success";
        this.prop_status_badge.textContent = "Enviado al carrito (AWS)";
      } else {
        this.prop_status_badge.className = "badge bg-info text-dark";
        this.prop_status_badge.textContent = "Simulado (Modo Local)";
      }
    }
    if (this.btn_confirm_prop) this.btn_confirm_prop.disabled = true;
    if (this.btn_cancel_prop) this.btn_cancel_prop.disabled = true;
  }

  mostrar_propuesta(propuesta) {
    if (!this.proposal_card) return;

    if (!propuesta) {
      this.proposal_card.dataset.state = "idle";
      if (this.prop_status_badge) {
        this.prop_status_badge.className = "badge bg-secondary";
        this.prop_status_badge.textContent = "En espera";
      }
      if (this.prop_transcription) this.prop_transcription.textContent = "Esperando tu orden...";
      if (this.prop_command_name) this.prop_command_name.textContent = "---";
      if (this.prop_code_badge) this.prop_code_badge.textContent = "Código: --";
      if (this.prop_duration_badge) this.prop_duration_badge.textContent = "Duración: --";
      if (this.prop_latency_badge) this.prop_latency_badge.textContent = "Latencia: --";
      if (this.prop_reason) this.prop_reason.textContent = "La IA propone el comando y tú decides Confirmar o Cancelar.";
      if (this.prop_json_preview) this.prop_json_preview.textContent = "{}";
      if (this.btn_confirm_prop) this.btn_confirm_prop.disabled = true;
      if (this.btn_cancel_prop) this.btn_cancel_prop.disabled = true;
      return;
    }

    const valida = Boolean(propuesta.valido);
    this.proposal_card.dataset.state = valida ? "valid" : "rejected";

    if (this.prop_status_badge) {
      this.prop_status_badge.className = valida ? "badge bg-success" : "badge bg-danger";
      this.prop_status_badge.textContent = valida ? "Propuesta válida (requiere confirmación)" : "Orden rechazada";
    }
    if (this.prop_transcription) {
      this.prop_transcription.textContent = propuesta.transcripcion ? `"${propuesta.transcripcion}"` : "(sin transcripción)";
    }
    if (this.prop_command_name) {
      this.prop_command_name.textContent = valida
        ? formatear_nombre_legible(propuesta.nombre_comando, propuesta.codigo)
        : "Rechazada";
    }
    if (this.prop_code_badge) {
      this.prop_code_badge.textContent = valida ? `Código: ${propuesta.codigo} (ID ${propuesta.id_comando})` : "Código: null";
    }
    if (this.prop_duration_badge) {
      this.prop_duration_badge.textContent = valida && propuesta.duracion_ms > 0 ? `Pulso: ${propuesta.duracion_ms} ms` : "Continuo / Directo";
    }
    if (this.prop_latency_badge) {
      this.prop_latency_badge.textContent = `Latencia: ${propuesta.latencia_ms ?? 0} ms`;
    }
    if (this.prop_reason) {
      this.prop_reason.textContent = String(propuesta.motivo || "");
    }
    if (this.prop_json_preview) {
      this.prop_json_preview.textContent = JSON.stringify(
        {
          valido: propuesta.valido,
          transcripcion: propuesta.transcripcion,
          codigo: propuesta.codigo,
          duracion_ms: propuesta.duracion_ms,
          proveedor: propuesta.proveedor
        },
        null,
        2
      );
    }

    if (this.stage_ai_text) {
      this.stage_ai_text.textContent = valida
        ? formatear_nombre_legible(propuesta.nombre_comando, propuesta.codigo)
        : "Orden rechazada";
    }
    if (this.stage_ai_meta) {
      this.stage_ai_meta.textContent = `"${propuesta.transcripcion || "---"}" · ${propuesta.proveedor || "ia"} (${propuesta.latencia_ms || 0} ms)`;
    }

    if (this.btn_confirm_prop) this.btn_confirm_prop.disabled = !valida;
    if (this.btn_cancel_prop) this.btn_cancel_prop.disabled = false;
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
  }

  mostrar_aceptacion_http(info) {
    if (!info) return;
    const nom = formatear_nombre_legible(info.comando, info.codigo);
    if (this.stage_http_status) {
      if (info.modo === "LOCAL") this.stage_http_status.textContent = `Simulado · ${nom}`;
      else if (info.modo === "ERROR") this.stage_http_status.textContent = "Error HTTP";
      else this.stage_http_status.textContent = `HTTP ${info.http_status || 201} · ${nom}`;
    }
    if (this.stage_http_meta) {
      if (info.modo === "LOCAL") this.stage_http_meta.textContent = `Modo local (sin red) · ${formatear_hora_local()}`;
      else if (info.modo === "ERROR") this.stage_http_meta.textContent = String(info.detalle || "Error de envío");
      else this.stage_http_meta.textContent = `Aceptado por API · ${formatear_hora_local(info.fecha_hora)}`;
    }
    if (this.quick_last_cmd && info.modo !== "ERROR") {
      this.quick_last_cmd.textContent = nom;
    }
    if (this.quick_last_meta) {
      if (info.modo === "LOCAL") {
        this.quick_last_meta.textContent = `Ejecutado en Modo Local a las ${formatear_hora_local()}`;
      } else if (info.modo === "ERROR") {
        this.quick_last_meta.textContent = String(info.detalle || "No se pudo enviar a AWS");
      } else {
        this.quick_last_meta.textContent = `Enviado a AWS a las ${formatear_hora_local(info.fecha_hora)}`;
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

  renderizar_guia_frases() {
    if (!this.legend_tbody) return;
    this.legend_tbody.innerHTML = "";
    for (const item of config.guia_frases) {
      const tr = document.createElement("tr");

      const td_cmd = document.createElement("td");
      td_cmd.className = "fw-bold text-warning";
      td_cmd.textContent = item.comando;

      const td_ex = document.createElement("td");
      td_ex.textContent = item.ejemplos;

      const td_cod = document.createElement("td");
      td_cod.className = "text-end font-monospace";
      td_cod.textContent = `${item.codigo} · ${item.duracion}`;

      tr.append(td_cmd, td_ex, td_cod);
      this.legend_tbody.appendChild(tr);
    }
  }

  registrar_consola(tipo, mensaje) {
    if (!this.console_log) return;
    const row = document.createElement("div");
    row.className = `log-row log-${String(tipo || "INFO").toLowerCase()}`;

    const ts = document.createElement("span");
    ts.className = "log-ts";
    ts.textContent = `[${formatear_hora_local()}]`;

    const badge = document.createElement("span");
    badge.className = "log-badge";
    badge.textContent = String(tipo || "INFO").toUpperCase();

    const text = document.createElement("span");
    text.className = "log-text";
    text.textContent = String(mensaje ?? "");

    row.append(ts, badge, text);
    this.console_log.prepend(row);
    while (this.console_log.children.length > this.max_log_items) {
      this.console_log.removeChild(this.console_log.lastElementChild);
    }
  }

  limpiar_consola() {
    if (this.console_log) {
      this.console_log.innerHTML = "";
    }
  }
}

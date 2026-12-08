/**
 * Controlador principal de la pestaña "Voz IA" integrado con el resto de la aplicación CONTROL.
 */
import { voice_config as config } from "./voice-config.js";
import { AudioManager } from "./audio-manager.js";
import { AiClient, ETIQUETAS_WAKE_WORD, validar_propuesta_ia, interpretar_texto_local } from "./ai-client.js";
import { VoiceCommandController } from "./voice-command-controller.js";
import { VoiceUiManager } from "./voice-ui.js";
import { formatear_nombre_comando } from "../format-utils.js";
import { mostrar_notificacion } from "../toast.js";

export class VoiceViewController {
  constructor(api_client, main_ui, callbacks = {}) {
    this.api = api_client;
    this.main_ui = main_ui;
    this.on_rds_confirmado = callbacks.on_rds_confirmado || null;
    this.on_movimiento_registrado = callbacks.on_movimiento_registrado || null;
    this.on_abrir_monitoreo = callbacks.on_abrir_monitoreo || null;
    this.on_animacion_3d = callbacks.on_animacion_3d || null;

    this.voz_ui = new VoiceUiManager();
    this.ai_client = new AiClient(config.voice_api_base_url);
    this.ia_en_linea = false;

    this.ai_client.establecer_proveedor_auth(() => this.api._construir_headers_auth());

    this.cmd_controller = new VoiceCommandController(this.api, {
      on_estado_sistema: (estado, detalle, flags) => {
        this.voz_ui.actualizar_estado_sistema(estado, detalle, flags);
      },
      on_propuesta_cambio: (propuesta) => {
        this.voz_ui.mostrar_propuesta(propuesta);
      },
      on_solicitud_comando: (info) => {
        this.voz_ui.mostrar_comando_solicitado(info);
      },
      on_aceptacion_http: (info) => {
        this.voz_ui.mostrar_aceptacion_http(info);
        this.on_animacion_3d?.({
          comando: info.comando,
          codigo: info.codigo,
          id_historial: info.id_historial ?? null,
          modo: info.modo,
          origen: info.modo === "REMOTO" ? config.origen_control : "WEB-VOZ-IA-LOCAL",
          fecha_hora: info.fecha_hora || new Date().toISOString()
        });
        const es_stop_interno_local =
          info.modo === "LOCAL" &&
          Number(info.codigo) === 9 &&
          /Cambio|Desarme|Pantalla|Fin de pulso/i.test(String(info.detalle || ""));
        if ((info.modo === "REMOTO" || info.modo === "LOCAL") && !es_stop_interno_local) {
          this.on_movimiento_registrado?.({
            comando: info.comando,
            codigo: info.codigo,
            id_historial: info.id_historial ?? null,
            modo: info.modo,
            origen: info.modo === "REMOTO" ? config.origen_control : "WEB-VOZ-IA-LOCAL",
            fecha_hora: info.fecha_hora || new Date().toISOString()
          });
        }
        if (info.modo === "REMOTO" && this.main_ui) {
          const nom_limpio = formatear_nombre_comando(info.comando);
          this.main_ui.mostrar_estado_accion?.("aceptado", `Voz IA enviada: ${nom_limpio}`);
          this.main_ui.reflejar_comando_visual?.(
            { codigo: info.codigo, nombre: info.comando },
            { alternar_toggles: !this.main_ui.ws_en_linea }
          );
        }
      },
      on_log: (tipo, msg) => {
        this.voz_ui.registrar_consola(tipo, msg);
      },
      on_rds_confirmado: (ok, es_error_db = false) => {
        this.on_rds_confirmado?.(ok, es_error_db);
      }
    });

    this.audio_manager = new AudioManager({
      on_estado_audio: (estado, texto) => {
        this.voz_ui.actualizar_estado_audio(estado, texto, this.audio_manager.grabando);
      },
      on_estado_escucha: (activa, detalle) => {
        this.voz_ui.actualizar_estado_escucha(activa, detalle);
      },
      on_estado_despierto: (despierto, clave) => {
        const etiq = ETIQUETAS_WAKE_WORD[clave] || "Gemi";
        this.voz_ui.actualizar_estado_despierto(despierto, etiq);
      },
      on_transcripcion_continua: async ({ texto, es_final, tiene_wake, accion, solo_activacion }) => {
        const etiq = ETIQUETAS_WAKE_WORD[this._palabra_clave_actual()] || "Gemi";
        if (!es_final) {
          this.voz_ui.actualizar_transcripcion_viva(
            tiene_wake ? `Escuché "${etiq}": "${texto}"...` : `Escuchando: "${texto}"`
          );
          return;
        }
        if (solo_activacion) {
          return;
        }
        const req_wake = this._requerir_wake_word();
        if (req_wake && !tiene_wake) {
          this.voz_ui.actualizar_transcripcion_viva(`Escuchado sin "${etiq}": "${texto}"`);
          return;
        }
        if (tiene_wake && !accion) {
          this.voz_ui.actualizar_transcripcion_viva(`Escuché "${etiq}", falta la acción (ej. "${etiq}, avanza").`);
          return;
        }
        this.voz_ui.actualizar_transcripcion_viva(`Orden entendida: "${texto}"`);
        this.voz_ui.registrar_consola("VOZ", `Frase detectada por escucha continua: "${texto}"`);
        await this._interpretar_con_ia({ tipo: "texto", texto });
      },
      on_nivel_onda: (samples) => {
        this.voz_ui.dibujar_onda(samples);
      },
      on_grabacion_completa: async ({ blob, mime_type, duracion_s, bytes }) => {
        this.voz_ui.registrar_consola(
          "VOZ",
          `Audio capturado (${duracion_s} s, ${(bytes / 1024).toFixed(1)} KB, ${mime_type}).`
        );
        await this._interpretar_con_ia({ tipo: "audio", blob, mime_type, duracion_s });
      },
      on_error: (msg) => {
        this.voz_ui.mostrar_alerta_seguridad(msg, "warning");
        mostrar_notificacion(msg, "warning", 4200);
        this.cmd_controller.cancelar_propuesta(msg);
      },
      on_log: (tipo, msg) => {
        this.voz_ui.registrar_consola(tipo, msg);
      }
    });
  }

  iniciar() {
    this.voz_ui.renderizar_guia_frases();
    this.cmd_controller.iniciar();
    this._vincular_eventos();
    this.verificar_salud_ia();
    this.voz_ui.registrar_consola(
      "INFO",
      "Pestaña Voz IA iniciada en Modo Local y DESARMADO. Pulsa Grabar o usa texto de prueba."
    );
  }

  configurar_catalogo(comandos) {
    this.cmd_controller.configurar_catalogo(comandos);
  }

  establecer_disponibilidad_red(estado_red) {
    this.cmd_controller.establecer_disponibilidad_red(estado_red);
  }

  establecer_bloqueo_invitado(bloqueado) {
    this.cmd_controller.establecer_bloqueo_invitado(bloqueado);
  }

  procesar_evento_ws(payload) {
    this.voz_ui.mostrar_evento_wss(payload);
  }

  ejecutar_detener_prioritario(motivo = "Detener prioritario (Voz IA)") {
    this.audio_manager.cancelar_grabacion();
    this.cmd_controller.detener(motivo);
  }

  _requerir_wake_word() {
    const sw = document.getElementById("voz-switch-wakeword");
    return sw ? Boolean(sw.checked) : true;
  }

  _requerir_confirmacion_manual() {
    const sw = document.getElementById("voz-switch-manual-confirm");
    return sw ? Boolean(sw.checked) : false;
  }

  _palabra_clave_actual() {
    const sel = document.getElementById("voz-select-wakeword");
    const val = String(sel?.value || "gemi").toLowerCase().trim();
    return ETIQUETAS_WAKE_WORD[val] ? val : "gemi";
  }

  al_salir_de_vista(vista_destino = "") {
    this.audio_manager.cancelar_grabacion();
    if (this.audio_manager.escucha_activa) {
      this.audio_manager.detener_escucha_continua("Micrófono cerrado al cambiar de pestaña");
    }
    this.cmd_controller.cancelar_propuesta("Cambio de pestaña: propuesta descartada");
    if (vista_destino !== "monitoreo" && this.cmd_controller.armado && !this.cmd_controller.modo_local) {
      this.cmd_controller.establecer_armado(false, { volver_a_local: true });
    }
  }

  async verificar_salud_ia() {
    try {
      const salud_ia = await this.ai_client.verificar_salud(4500);
      this.ia_en_linea = true;
      const gem = salud_ia?.proveedores?.gemini?.configurado;
      const grq = salud_ia?.proveedores?.groq?.configurado;
      const txt = gem && grq ? "Gemini + Groq listos" : gem ? "Gemini listo" : grq ? "Groq listo" : "Sin clave .env";
      this.voz_ui.actualizar_indicador_ia(gem || grq ? "online" : "warning", txt);
      this.cmd_controller.establecer_disponibilidad_red({ ia: Boolean(gem || grq) });
    } catch (_err) {
      this.ia_en_linea = false;
      this.voz_ui.actualizar_indicador_ia("warning", "Sin servidor IA (Solo Local)");
      this.cmd_controller.establecer_disponibilidad_red({ ia: false });
    }
  }

  async _interpretar_con_ia({ tipo, blob = null, mime_type = "audio/webm", duracion_s = 1.0, texto = "" }) {
    const proveedor = document.getElementById("voz-select-provider")?.value || "gemini";
    const requerir_wake_word = this._requerir_wake_word();
    const palabra_clave = this._palabra_clave_actual();
    this.cmd_controller.marcar_interpretando(proveedor);
    this.voz_ui.mostrar_alerta_seguridad("");

    try {
      let raw_resp = null;
      if (tipo === "texto") {
        if (this.ia_en_linea) {
          try {
            raw_resp = await this.ai_client.interpretar_texto({ texto, proveedor, requerir_wake_word, palabra_clave });
          } catch (_err_remoto) {
            raw_resp = interpretar_texto_local(texto, this.cmd_controller.catalogo, { requerir_wake_word, palabra_clave });
            this.voz_ui.registrar_consola("INFO", "Intérprete remoto no respondió; frase evaluada localmente para no cortar envío.");
          }
        } else {
          raw_resp = interpretar_texto_local(texto, this.cmd_controller.catalogo, { requerir_wake_word, palabra_clave });
        }
      } else {
        if (!this.ia_en_linea) {
          throw new Error(
            "Para analizar audio grabado de 8 s se requiere el servidor /voice/interpret; usa el micrófono continuo arriba (ya activo sin servidor extra) o texto."
          );
        }
        raw_resp = await this.ai_client.interpretar_audio({
          blob,
          mime_type,
          duracion_s,
          proveedor,
          requerir_wake_word,
          palabra_clave
        });
      }

      const validada = validar_propuesta_ia(
        raw_resp,
        this.cmd_controller.catalogo,
        config.control_seguro,
        { requerir_wake_word, palabra_clave }
      );
      this.cmd_controller.recibir_propuesta(validada);
      if (!validada.valido) {
        this.voz_ui.mostrar_alerta_seguridad(validada.motivo, "warning");
      } else if (!this._requerir_confirmacion_manual()) {
        const es_remoto = Boolean(this.cmd_controller.armado && !this.cmd_controller.modo_local);
        const ok = await this.cmd_controller.confirmar_propuesta();
        this.voz_ui.mostrar_orden_ejecutada(validada, es_remoto, ok);
      }
    } catch (error) {
      const msg = error?.es_cuota
        ? `Cuota gratuita agotada (HTTP 429) en ${proveedor}. Cambia de proveedor o espera unos segundos.`
        : error?.message || "Error consultando el servicio auxiliar IA.";
      this.voz_ui.mostrar_alerta_seguridad(msg, "danger");
      this.voz_ui.registrar_consola("ERROR", msg);
      this.cmd_controller.recibir_propuesta({ valido: false, transcripcion: texto || "", motivo: msg, proveedor });
    }
  }

  _vincular_eventos() {
    document.getElementById("voz-btn-listen")?.addEventListener("click", async () => {
      this.voz_ui.mostrar_alerta_seguridad("");
      if (this.audio_manager.escucha_activa) {
        this.audio_manager.detener_escucha_continua("Micrófono desactivado manualmente");
        return;
      }
      try {
        await this.audio_manager.iniciar_escucha_continua();
        if (this.cmd_controller.modo_local) {
          const aviso = this.cmd_controller.bloqueado_por_invitado
            ? "Modo Invitado: inicia sesión arriba o activa la prueba de 10 min en Control para mover el carrito en AWS."
            : "Estás en Modo Local (no mueve el carrito). Activa 'Enviar al carrito (AWS)' arriba para control real.";
          this.voz_ui.mostrar_alerta_seguridad(aviso, "warning");
        }
      } catch (err) {
        this.voz_ui.mostrar_alerta_seguridad(err.message, "warning");
      }
    });

    document.getElementById("voz-switch-manual-confirm")?.addEventListener("change", (e) => {
      this.voz_ui.establecer_confirmacion_manual(Boolean(e.target.checked));
    });

    document.getElementById("voz-select-wakeword")?.addEventListener("change", (e) => {
      const clave = this._palabra_clave_actual();
      const etiq = ETIQUETAS_WAKE_WORD[clave] || "Gemi";
      this.audio_manager.establecer_palabra_clave(clave);
      this.voz_ui.actualizar_ejemplos_palabra(etiq);
      if (!this.audio_manager.escucha_activa) {
        this.voz_ui.actualizar_transcripcion_viva(`Presiona Activar micrófono y di por ejemplo: "${etiq}, avanza".`);
      }
    });

    document.getElementById("voz-btn-open-monitoring")?.addEventListener("click", () => {
      this.on_abrir_monitoreo?.();
    });

    document.getElementById("voz-btn-record")?.addEventListener("click", async () => {
      this.voz_ui.mostrar_alerta_seguridad("");
      this.cmd_controller.marcar_grabando();
      try {
        await this.audio_manager.iniciar_grabacion();
      } catch (err) {
        this.cmd_controller.cancelar_propuesta(err.message);
      }
    });

    document.getElementById("voz-btn-finish")?.addEventListener("click", () => {
      this.audio_manager.finalizar_grabacion();
    });

    document.getElementById("voz-btn-cancel")?.addEventListener("click", () => {
      this.audio_manager.cancelar_grabacion();
      this.cmd_controller.cancelar_propuesta("Grabación cancelada");
    });

    document.getElementById("voz-btn-confirm-proposal")?.addEventListener("click", async () => {
      await this.cmd_controller.confirmar_propuesta();
    });

    document.getElementById("voz-btn-cancel-proposal")?.addEventListener("click", () => {
      this.cmd_controller.cancelar_propuesta("Propuesta descartada por el usuario");
    });

    document.getElementById("voz-btn-emergency-stop")?.addEventListener("click", () => {
      this.ejecutar_detener_prioritario("Botón prioritario DETENER en pestaña Voz IA");
    });

    document.getElementById("voz-switch-local-mode")?.addEventListener("change", (e) => {
      this.voz_ui.mostrar_alerta_seguridad("");
      this.cmd_controller.establecer_modo_local(e.target.checked);
    });

    document.getElementById("voz-switch-arm-send")?.addEventListener("change", (e) => {
      const activar = Boolean(e.target.checked);
      const ok = this.cmd_controller.establecer_armado(activar, { volver_a_local: !activar });
      if (!ok) {
        e.target.checked = false;
        const motivo = this.cmd_controller.ultimo_error_armado || "No se pudo habilitar el envío a AWS.";
        this.voz_ui.mostrar_alerta_seguridad(motivo, "warning");
        mostrar_notificacion(motivo, "warning", 4600);
      } else {
        this.voz_ui.mostrar_alerta_seguridad("");
        if (activar) {
          mostrar_notificacion("Envío a AWS activo: confirma cada orden de voz para enviarla.", "success", 3200);
        }
      }
    });

    document.getElementById("voz-form-text")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("voz-input-text");
      const texto = input?.value.trim() || "";
      if (!texto) return;
      await this._interpretar_con_ia({ tipo: "texto", texto });
    });

    document.getElementById("voz-btn-save-url")?.addEventListener("click", () => {
      const val = document.getElementById("voz-input-url")?.value.trim();
      if (!val) return;
      this.ai_client.establecer_url_base(val);
      this.voz_ui.registrar_consola("INFO", `URL del servicio auxiliar IA actualizada a ${this.ai_client.base_url}`);
      this.verificar_salud_ia();
    });

    document.querySelectorAll("#panel-voz [data-voz-sim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const phrase = btn.dataset.vozSim || "";
        const input = document.getElementById("voz-input-text");
        if (input) input.value = phrase;
        const proveedor = document.getElementById("voz-select-provider")?.value || "gemini";
        const resp = interpretar_texto_local(phrase, this.cmd_controller.catalogo, {
          requerir_wake_word: this._requerir_wake_word(),
          palabra_clave: this._palabra_clave_actual()
        });
        resp.proveedor = `sim-${proveedor}`;
        this.cmd_controller.recibir_propuesta(resp);
      });
    });

    document.getElementById("voz-btn-clear-console")?.addEventListener("click", () => {
      this.voz_ui.limpiar_consola();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) return;
      this.audio_manager.cancelar_grabacion();
      if (this.audio_manager.escucha_activa) {
        this.audio_manager.detener_escucha_continua("Micrófono cerrado al ocultar pantalla");
      }
      this.cmd_controller.cancelar_propuesta("Propuesta cancelada al ocultar pantalla");
    });

    window.addEventListener("pagehide", () => {
      this.audio_manager.liberar_recursos();
      if (this.cmd_controller.armado && !this.cmd_controller.modo_local) {
        this.cmd_controller.desarmar_por_fallo("Página cerrada o en segundo plano (pagehide)", true);
      }
    });
  }
}

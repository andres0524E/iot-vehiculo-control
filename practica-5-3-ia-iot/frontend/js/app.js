/**
 * Orquestador Principal — Práctica 5.3 IA para IoT (Control por Voz con Gemini y Groq).
 */
import { config } from "./config.js";
import { ApiClient, crear_adaptador_comandos_rest } from "./api-client.js";
import { WsClient } from "./ws-client.js";
import { AudioManager } from "./audio-manager.js";
import { AiClient, ETIQUETAS_WAKE_WORD, validar_propuesta_ia, interpretar_texto_local } from "./ai-client.js";
import { VoiceCommandController } from "./command-controller.js";
import { VoiceUiManager } from "./ui.js";

const api = new ApiClient();
const adaptador_rest = crear_adaptador_comandos_rest(api);
const ai_client = new AiClient(config.voice_api_base_url);
const ui = new VoiceUiManager();

let api_en_linea = false;
let rds_confirmado = false;
let ia_en_linea = false;
let fallos_consecutivos_api = 0;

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

const cmd_controller = new VoiceCommandController(adaptador_rest, {
  on_estado_sistema: (estado, detalle, flags) => {
    ui.actualizar_estado_sistema(estado, detalle, flags);
  },
  on_propuesta_cambio: (propuesta) => {
    ui.mostrar_propuesta(propuesta);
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
  on_rds_confirmado: (ok, es_error_db = false) => {
    actualizar_rds_autentico(ok, es_error_db);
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
    if (ev === "movimiento_individual") {
      ui.registrar_consola("WSS", `Evento WSS: ${datos.comando || payload.comando} (cód ${datos.codigo ?? payload.codigo})`);
    } else if (ev === "estado_inicial") {
      ui.registrar_consola("WSS", "Evento estado_inicial recibido.");
    }
  },
  on_unexpected_disconnect: (motivo) => {
    ui.registrar_consola("WARN", `${motivo} -> Desarmando envío remoto`);
    cmd_controller.desarmar_por_fallo(motivo, true);
  }
});

const audio_manager = new AudioManager({
  on_estado_audio: (estado, texto) => {
    ui.actualizar_estado_audio(estado, texto, audio_manager.grabando);
  },
  on_estado_escucha: (activa, detalle) => {
    ui.actualizar_estado_escucha(activa, detalle);
  },
  on_estado_despierto: (despierto, clave) => {
    const etiq = ETIQUETAS_WAKE_WORD[clave] || "Gemi";
    ui.actualizar_estado_despierto(despierto, etiq);
  },
  on_transcripcion_continua: async ({ texto, es_final, tiene_wake, accion, solo_activacion }) => {
    const etiq = ETIQUETAS_WAKE_WORD[palabra_clave_actual()] || "Gemi";
    if (!es_final) {
      ui.actualizar_transcripcion_viva(
        tiene_wake ? `Escuché "${etiq}": "${texto}"...` : `Escuchando: "${texto}"`
      );
      return;
    }
    if (solo_activacion) {
      return;
    }
    const req_wake = requerir_wake_word();
    if (req_wake && !tiene_wake) {
      ui.actualizar_transcripcion_viva(`Escuchado sin "${etiq}": "${texto}"`);
      return;
    }
    if (tiene_wake && !accion) {
      ui.actualizar_transcripcion_viva(`Escuché "${etiq}", falta la acción (ej. "${etiq}, avanza").`);
      return;
    }
    ui.actualizar_transcripcion_viva(`Orden entendida: "${texto}"`);
    ui.registrar_consola("VOZ", `Frase detectada por escucha continua: "${texto}"`);
    await interpretar_con_ia({ tipo: "texto", texto });
  },
  on_nivel_onda: (samples) => {
    ui.dibujar_onda(samples);
  },
  on_grabacion_completa: async ({ blob, mime_type, duracion_s, bytes }) => {
    ui.registrar_consola("VOZ", `Audio capturado (${duracion_s} s, ${(bytes / 1024).toFixed(1)} KB, ${mime_type}).`);
    await interpretar_con_ia({ tipo: "audio", blob, mime_type, duracion_s });
  },
  on_error: (msg) => {
    ui.mostrar_alerta_seguridad(msg, "warning");
    cmd_controller.cancelar_propuesta(msg);
  },
  on_log: (tipo, msg) => {
    ui.registrar_consola(tipo, msg);
  }
});

function requerir_wake_word() {
  const sw = document.getElementById("switch-wakeword");
  return sw ? Boolean(sw.checked) : true;
}

function requerir_confirmacion_manual() {
  const sw = document.getElementById("switch-manual-confirm");
  return sw ? Boolean(sw.checked) : false;
}

function palabra_clave_actual() {
  const sel = document.getElementById("select-wakeword");
  const val = String(sel?.value || "gemi").toLowerCase().trim();
  return ETIQUETAS_WAKE_WORD[val] ? val : "gemi";
}

async function interpretar_con_ia({ tipo, blob = null, mime_type = "audio/webm", duracion_s = 1.0, texto = "" }) {
  const proveedor = document.getElementById("select-provider")?.value || "gemini";
  const req_wake = requerir_wake_word();
  const palabra_clave = palabra_clave_actual();
  cmd_controller.marcar_interpretando(proveedor);
  ui.mostrar_alerta_seguridad("");

  try {
    let raw_resp = null;
    if (tipo === "texto") {
      if (ia_en_linea) {
        try {
          raw_resp = await ai_client.interpretar_texto({ texto, proveedor, requerir_wake_word: req_wake, palabra_clave });
        } catch (_err_remoto) {
          raw_resp = interpretar_texto_local(texto, cmd_controller.catalogo, {
            requerir_wake_word: req_wake,
            palabra_clave
          });
          ui.registrar_consola("INFO", "Intérprete remoto no respondió; frase evaluada localmente para no cortar envío.");
        }
      } else {
        raw_resp = interpretar_texto_local(texto, cmd_controller.catalogo, {
          requerir_wake_word: req_wake,
          palabra_clave
        });
      }
    } else {
      if (!ia_en_linea) {
        throw new Error(
          "Para analizar audio grabado de 8 s se requiere el servidor /voice/interpret; usa el micrófono continuo arriba o texto."
        );
      }
      raw_resp = await ai_client.interpretar_audio({
        blob,
        mime_type,
        duracion_s,
        proveedor,
        requerir_wake_word: req_wake,
        palabra_clave
      });
    }

    const validada = validar_propuesta_ia(
      raw_resp,
      cmd_controller.catalogo,
      config.control_seguro,
      { requerir_wake_word: req_wake, palabra_clave }
    );
    cmd_controller.recibir_propuesta(validada);
    if (!validada.valido) {
      ui.mostrar_alerta_seguridad(validada.motivo, "warning");
    } else if (!requerir_confirmacion_manual()) {
      const es_remoto = Boolean(cmd_controller.armado && !cmd_controller.modo_local);
      const ok = await cmd_controller.confirmar_propuesta();
      ui.mostrar_orden_ejecutada(validada, es_remoto, ok);
    }
  } catch (error) {
    const msg = error?.es_cuota
      ? `Cuota gratuita agotada (HTTP 429) en ${proveedor}. Cambia de proveedor o espera unos segundos.`
      : error?.message || "Error consultando el servicio auxiliar IA.";
    ui.mostrar_alerta_seguridad(msg, "danger");
    ui.registrar_consola("ERROR", msg);
    cmd_controller.recibir_propuesta({ valido: false, transcripcion: texto || "", motivo: msg, proveedor });
  }
}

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

  try {
    const salud_ia = await ai_client.verificar_salud(4500);
    ia_en_linea = true;
    const gem = salud_ia?.proveedores?.gemini?.configurado;
    const grq = salud_ia?.proveedores?.groq?.configurado;
    const txt = gem && grq ? "Gemini + Groq listos" : gem ? "Gemini listo" : grq ? "Groq listo" : "Sin clave .env";
    ui.actualizar_indicador_ia(gem || grq ? "online" : "warning", txt);
    cmd_controller.establecer_disponibilidad_red({ ia: Boolean(gem || grq) });
  } catch (_err_ia) {
    ia_en_linea = false;
    ui.actualizar_indicador_ia("warning", "Sin servidor IA (Solo Local)");
    cmd_controller.establecer_disponibilidad_red({ ia: false });
  }
}

async function cargar_datos_iniciales() {
  ui.renderizar_guia_frases();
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
      ui.registrar_consola("RDS", `Catálogo cargado desde Amazon RDS: ${comandos.length} comandos.`);
    }
  } catch (error) {
    actualizar_rds_autentico(false, Boolean(error.is_db_error || error.status === 500));
    ui.registrar_consola("WARN", `Usando catálogo de respaldo local (${error.message || "sin RDS"}).`);
  }
}

document.getElementById("btn-voice-listen")?.addEventListener("click", async () => {
  ui.mostrar_alerta_seguridad("");
  if (audio_manager.escucha_activa) {
    audio_manager.detener_escucha_continua("Micrófono desactivado manualmente");
    return;
  }
  try {
    await audio_manager.iniciar_escucha_continua();
    if (cmd_controller.modo_local) {
      ui.mostrar_alerta_seguridad(
        "Estás en Modo Local (no mueve el carrito). Activa 'Enviar al carrito (AWS)' arriba para control real.",
        "warning"
      );
    }
  } catch (err) {
    ui.mostrar_alerta_seguridad(err.message, "warning");
  }
});

document.getElementById("switch-manual-confirm")?.addEventListener("change", (e) => {
  ui.establecer_confirmacion_manual(Boolean(e.target.checked));
});

document.getElementById("select-wakeword")?.addEventListener("change", () => {
  const clave = palabra_clave_actual();
  const etiq = ETIQUETAS_WAKE_WORD[clave] || "Gemi";
  audio_manager.establecer_palabra_clave(clave);
  ui.actualizar_ejemplos_palabra(etiq);
  if (!audio_manager.escucha_activa) {
    ui.actualizar_transcripcion_viva(`Presiona Activar micrófono y di por ejemplo: "${etiq}, avanza".`);
  }
});

document.getElementById("btn-voice-record")?.addEventListener("click", async () => {
  ui.mostrar_alerta_seguridad("");
  cmd_controller.marcar_grabando();
  try {
    await audio_manager.iniciar_grabacion();
  } catch (err) {
    cmd_controller.cancelar_propuesta(err.message);
  }
});

document.getElementById("btn-voice-finish")?.addEventListener("click", () => {
  audio_manager.finalizar_grabacion();
});

document.getElementById("btn-voice-cancel")?.addEventListener("click", () => {
  audio_manager.cancelar_grabacion();
  cmd_controller.cancelar_propuesta("Grabación cancelada");
});

document.getElementById("btn-confirm-proposal")?.addEventListener("click", async () => {
  await cmd_controller.confirmar_propuesta();
});

document.getElementById("btn-cancel-proposal")?.addEventListener("click", () => {
  cmd_controller.cancelar_propuesta("Propuesta descartada por el usuario");
});

document.getElementById("btn-emergency-stop")?.addEventListener("click", () => {
  audio_manager.cancelar_grabacion();
  cmd_controller.detener("Botón prioritario DETENER presionado");
});

document.getElementById("switch-local-mode")?.addEventListener("change", (e) => {
  ui.mostrar_alerta_seguridad("");
  cmd_controller.establecer_modo_local(e.target.checked);
});

document.getElementById("switch-arm-send")?.addEventListener("change", (e) => {
  const activar = Boolean(e.target.checked);
  const ok = cmd_controller.establecer_armado(activar, { volver_a_local: !activar });
  if (!ok) {
    e.target.checked = false;
    ui.mostrar_alerta_seguridad(cmd_controller.ultimo_error_armado || "No se pudo habilitar el envío a AWS.", "warning");
  } else {
    ui.mostrar_alerta_seguridad("");
  }
});

document.getElementById("form-voice-text")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("input-voice-text");
  const texto = input?.value.trim() || "";
  if (!texto) return;
  await interpretar_con_ia({ tipo: "texto", texto });
});

document.getElementById("btn-save-voice-url")?.addEventListener("click", () => {
  const val = document.getElementById("input-voice-url")?.value.trim();
  if (!val) return;
  ai_client.establecer_url_base(val);
  ui.registrar_consola("INFO", `URL del servicio auxiliar IA actualizada a ${ai_client.base_url}`);
  comprobar_conectividad_aws(false);
});

document.querySelectorAll("[data-voice-sim]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const phrase = btn.dataset.voiceSim || "";
    const input = document.getElementById("input-voice-text");
    if (input) input.value = phrase;
    const proveedor = document.getElementById("select-provider")?.value || "gemini";
    const resp = interpretar_texto_local(phrase, cmd_controller.catalogo, {
      requerir_wake_word: requerir_wake_word(),
      palabra_clave: palabra_clave_actual()
    });
    resp.proveedor = `sim-${proveedor}`;
    cmd_controller.recibir_propuesta(resp);
  });
});

document.getElementById("btn-refresh-health")?.addEventListener("click", () => {
  ws_client.conectar(config.id_vehiculo, true);
  cargar_datos_iniciales();
});

document.getElementById("btn-clear-console")?.addEventListener("click", () => {
  ui.limpiar_consola();
});

window.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName || "";
  if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
    e.preventDefault();
    audio_manager.cancelar_grabacion();
    cmd_controller.detener("Tecla Espacio (DETENER prioritario)");
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  audio_manager.cancelar_grabacion();
  if (audio_manager.escucha_activa) {
    audio_manager.detener_escucha_continua("Micrófono cerrado al ocultar pantalla");
  }
  if (cmd_controller.armado && !cmd_controller.modo_local) {
    cmd_controller.desarmar_por_fallo("Pantalla oculta (visibilitychange)", true);
  } else {
    cmd_controller.cancelar_propuesta("Propuesta cancelada al ocultar pantalla");
  }
});

window.addEventListener("pagehide", () => {
  audio_manager.liberar_recursos();
  if (cmd_controller.armado && !cmd_controller.modo_local) {
    cmd_controller.desarmar_por_fallo("Página cerrada o en segundo plano (pagehide)", true);
  }
});

cmd_controller.iniciar();
ws_client.conectar(config.id_vehiculo);
cargar_datos_iniciales();
setInterval(() => comprobar_conectividad_aws(true), config.health_poll_interval_ms);
ui.registrar_consola("INFO", "Aplicación 5.3 iniciada en Modo Local y DESARMADO.");

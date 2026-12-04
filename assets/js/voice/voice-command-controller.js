/**
 * Controlador de Estados y Despacho Seguro para la pestaña Voz IA de CONTROL.
 * Reutiliza el cliente REST compartido (`ApiClient`) y el bloqueo RBAC/Invitado.
 */
import { config as main_config } from "../config.js";
import { voice_config as config } from "./voice-config.js";

export const ESTADOS_VOZ = {
  DESARMADO: "DESARMADO",
  GRABANDO: "GRABANDO",
  INTERPRETANDO: "INTERPRETANDO",
  PROPUESTA: "PROPUESTA",
  CONFIRMADO: "CONFIRMADO",
  ERROR: "ERROR"
};

const CODIGOS_PULSO_BRAZO = new Set([5, 6]);
const CODIGOS_PULSO_AUXILIAR = new Set([10, 11, 13, 14, 15]);

export class VoiceCommandController {
  constructor(api_client, callbacks = {}) {
    this.api = api_client;
    this.on_estado_sistema = callbacks.on_estado_sistema || null;
    this.on_propuesta_cambio = callbacks.on_propuesta_cambio || null;
    this.on_solicitud_comando = callbacks.on_solicitud_comando || null;
    this.on_aceptacion_http = callbacks.on_aceptacion_http || null;
    this.on_log = callbacks.on_log || null;
    this.on_rds_confirmado = callbacks.on_rds_confirmado || null;

    this.catalogo = [];
    this.mapa_por_codigo = new Map();
    this.comando_detener = null;
    this.configurar_catalogo(config.catalogo_respaldo);

    this.modo_local = Boolean(config.control_seguro.iniciar_modo_local);
    this.armado = Boolean(config.control_seguro.iniciar_armado);
    this.estado_actual = ESTADOS_VOZ.DESARMADO;
    this.bloqueado_por_invitado = false;
    this.ultimo_error_armado = "";

    this.api_disponible = true;
    this.ws_disponible = true;
    this.ia_disponible = false;

    this.propuesta_vigente = null;
    this.movimiento_no_stop_activo = false;
    this.ultimo_codigo_activo = 9;
    this.timer_pulso = null;
    this.pulso_activo = false;
    this.secuencia_peticion = 0;
  }

  establecer_bloqueo_invitado(bloqueado) {
    this.bloqueado_por_invitado = Boolean(bloqueado);
    if (this.bloqueado_por_invitado && this.armado && !this.modo_local) {
      this.desarmar_por_fallo("Sesión de invitado sin prueba activa: envío remoto desarmado", false);
    }
  }

  configurar_catalogo(lista_comandos = []) {
    const base =
      Array.isArray(lista_comandos) && lista_comandos.length > 0
        ? lista_comandos
        : config.catalogo_respaldo;

    this.catalogo = base.filter((c) => Boolean(c.activo ?? 1));
    this.mapa_por_codigo.clear();
    this.comando_detener = null;

    for (const cmd of this.catalogo) {
      const cod = Number(cmd.codigo);
      this.mapa_por_codigo.set(cod, cmd);
      if (cod === 9 || String(cmd.nombre || "").toLowerCase().includes("detener")) {
        this.comando_detener = cmd;
      }
    }
    if (!this.comando_detener) {
      this.comando_detener = { id_comando: 9, codigo: 9, nombre: "DETENER", activo: 1 };
      this.mapa_por_codigo.set(9, this.comando_detener);
    }
  }

  obtener_comando_por_codigo(codigo) {
    const cod = Number(codigo);
    return (
      this.mapa_por_codigo.get(cod) ||
      config.catalogo_respaldo.find((c) => Number(c.codigo) === cod) ||
      null
    );
  }

  iniciar() {
    this.propuesta_vigente = null;
    this.on_propuesta_cambio?.(null);
    this._establecer_estado(ESTADOS_VOZ.DESARMADO, "Iniciado en Modo Local y DESARMADO");
  }

  establecer_disponibilidad_red({ api = this.api_disponible, ws = this.ws_disponible, ia = this.ia_disponible } = {}) {
    this.api_disponible = Boolean(api);
    this.ws_disponible = Boolean(ws);
    this.ia_disponible = Boolean(ia);

    if (this.armado && !this.modo_local && (!this.api_disponible || !this.ws_disponible)) {
      this.desarmar_por_fallo(
        !this.api_disponible
          ? "API AWS desconectada: envío remoto desarmado"
          : "WebSocket WSS desconectado: envío remoto desarmado",
        false
      );
    }
  }

  establecer_modo_local(es_local) {
    const nuevo = Boolean(es_local);
    if (this.modo_local === nuevo) return;

    const estaba_armado_remoto = !this.modo_local && this.armado;
    this.cancelar_propuesta("Propuesta invalidada al cambiar de modo");
    this._limpiar_pulso();

    this.modo_local = nuevo;
    this.armado = false;
    this.ultimo_error_armado = "";

    if (estaba_armado_remoto && this.api_disponible) {
      this.ejecutar_detener_prioritario("Cambio a Modo Local -> STOP preventivo", {
        forzar_remoto_si_api: true
      });
    }

    this._establecer_estado(
      ESTADOS_VOZ.DESARMADO,
      this.modo_local
        ? "Modo Local activado (pruebas sin envío HTTP a AWS)"
        : "Modo Remoto AWS seleccionado (habilita Enviar a AWS para transmitir)"
    );
  }

  establecer_armado(habilitar, opciones = {}) {
    const desea_armar = Boolean(habilitar);

    if (!desea_armar) {
      const estaba_moviendo = this.movimiento_no_stop_activo;
      const estaba_remoto = !this.modo_local;
      this.ultimo_error_armado = "";
      this.cancelar_propuesta("Sistema desarmado manualmente");
      this._limpiar_pulso();
      this.armado = false;
      if (opciones.volver_a_local) {
        this.modo_local = true;
      }
      this._establecer_estado(
        ESTADOS_VOZ.DESARMADO,
        this.modo_local ? "Modo Local activado" : "Sistema DESARMADO manualmente"
      );
      if (estaba_moviendo) {
        this.ejecutar_detener_prioritario("Desarme manual", { forzar_remoto_si_api: estaba_remoto });
      }
      return true;
    }

    if (this.bloqueado_por_invitado) {
      this.armado = false;
      this.ultimo_error_armado =
        "Modo Invitado: inicia sesión arriba o activa la prueba de 10 min en Control para enviar a AWS.";
      this._establecer_estado(ESTADOS_VOZ.ERROR, this.ultimo_error_armado);
      return false;
    }

    const sera_remoto = !this.modo_local || !opciones.mantener_modo_local;
    if (sera_remoto && !this.api_disponible) {
      this.armado = false;
      this.ultimo_error_armado = "API AWS no disponible: espera a que el indicador API esté en verde.";
      this._establecer_estado(ESTADOS_VOZ.ERROR, this.ultimo_error_armado);
      return false;
    }
    if (sera_remoto && !this.ws_disponible) {
      this.armado = false;
      this.ultimo_error_armado = "WebSocket WSS desconectado: espera a que WSS esté en línea.";
      this._establecer_estado(ESTADOS_VOZ.ERROR, this.ultimo_error_armado);
      return false;
    }

    if (sera_remoto) {
      this.modo_local = false;
    }

    this.ultimo_error_armado = "";
    this.armado = true;
    this._establecer_estado(
      this.propuesta_vigente ? ESTADOS_VOZ.PROPUESTA : ESTADOS_VOZ.DESARMADO,
      this.modo_local
        ? "Modo Local listo para probar comandos de voz"
        : "Envío REMOTO AWS ARMADO (la IA propone, tú confirmas)"
    );
    return true;
  }

  marcar_grabando() {
    this.propuesta_vigente = null;
    this.on_propuesta_cambio?.(null);
    this._establecer_estado(ESTADOS_VOZ.GRABANDO, "Escuchando instrucción en español (máx 8 s)...");
  }

  marcar_interpretando(proveedor = "gemini") {
    this._establecer_estado(ESTADOS_VOZ.INTERPRETANDO, `Analizando audio con IA (${proveedor})...`);
  }

  recibir_propuesta(propuesta_validada) {
    if (!propuesta_validada || !propuesta_validada.valido || !propuesta_validada.codigo) {
      const motivo = propuesta_validada?.motivo || "Orden rechazada por validación.";
      this.propuesta_vigente = null;
      this.on_propuesta_cambio?.(propuesta_validada || null);
      this._establecer_estado(ESTADOS_VOZ.ERROR, motivo);
      this.on_log?.("WARN", motivo);
      return false;
    }

    this.propuesta_vigente = propuesta_validada;
    this.on_propuesta_cambio?.(propuesta_validada);
    this._establecer_estado(
      ESTADOS_VOZ.PROPUESTA,
      `Propuesta lista: ${propuesta_validada.nombre_comando} (cód ${propuesta_validada.codigo}) · Confirma para ejecutar`
    );
    return true;
  }

  cancelar_propuesta(motivo = "Propuesta cancelada por el usuario") {
    if (!this.propuesta_vigente) {
      if (this.estado_actual === ESTADOS_VOZ.GRABANDO || this.estado_actual === ESTADOS_VOZ.INTERPRETANDO) {
        this._establecer_estado(ESTADOS_VOZ.DESARMADO, motivo);
      }
      return;
    }
    this.propuesta_vigente = null;
    this.on_propuesta_cambio?.(null);
    this._establecer_estado(ESTADOS_VOZ.DESARMADO, motivo);
    this.on_log?.("INFO", motivo);
  }

  async confirmar_propuesta() {
    const prop = this.propuesta_vigente;
    if (!prop || !prop.valido) {
      this.on_log?.("WARN", "No hay ninguna propuesta vigente para confirmar.");
      return false;
    }

    const cod_num = Number(prop.codigo);
    const cmd = this.obtener_comando_por_codigo(cod_num);
    if (!cmd) {
      this.cancelar_propuesta(`Código ${prop.codigo} no disponible en el catálogo activo`);
      return false;
    }

    this.propuesta_vigente = null;
    this.on_propuesta_cambio?.(null);

    if (cod_num === 9) {
      this._establecer_estado(ESTADOS_VOZ.CONFIRMADO, "Confirmado: DETENER prioritario");
      await this.detener("Confirmado comando de voz: DETENER");
      return true;
    }

    if (!this.armado && !this.modo_local) {
      this._establecer_estado(
        ESTADOS_VOZ.DESARMADO,
        "Propuesta bloqueada: activa Enviar a AWS o cambia a Modo Local"
      );
      this.on_solicitud_comando?.({
        simbolo: "BLOQUEADO_DESARMADO",
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "DESARMADO",
        motivo: "Confirmación bloqueada (Enviar a AWS apagado)"
      });
      return false;
    }

    this._limpiar_pulso();

    if (CODIGOS_PULSO_BRAZO.has(cod_num)) {
      const dur = Math.max(
        Number(config.control_seguro.duracion_min_ms) || 500,
        Math.min(Number(config.control_seguro.duracion_max_ms) || 1000, Number(prop.duracion_ms) || 750)
      );
      this.pulso_activo = true;
      this._establecer_estado(ESTADOS_VOZ.CONFIRMADO, `Ejecutando ${cmd.nombre} (pulso ${dur} ms)`);
      const ok = await this._despachar_comando(cmd, `Voz IA confirmada (${dur} ms)`);
      if (!ok || !this.pulso_activo) {
        this.pulso_activo = false;
        return ok;
      }
      this.timer_pulso = setTimeout(() => {
        this.timer_pulso = null;
        this.pulso_activo = false;
        this.ejecutar_detener_prioritario(`Fin de pulso acotado (${dur} ms)`);
      }, dur);
      return true;
    }

    this._establecer_estado(ESTADOS_VOZ.CONFIRMADO, `Confirmado: ${cmd.nombre} (cód ${cmd.codigo})`);
    return await this._despachar_comando(cmd, `Voz IA confirmada: "${prop.transcripcion}"`);
  }

  async detener(motivo = "DETENER directo (sin IA)") {
    this.propuesta_vigente = null;
    this.on_propuesta_cambio?.(null);
    this._limpiar_pulso();
    await this.ejecutar_detener_prioritario(motivo);
    this._establecer_estado(ESTADOS_VOZ.DESARMADO, motivo);
  }

  async desarmar_por_fallo(motivo = "Fallo detectado", intentar_stop_remoto = true) {
    const estaba_armado_remoto = this.armado && !this.modo_local;
    const requiere_stop =
      estaba_armado_remoto && (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9);

    this.propuesta_vigente = null;
    this.on_propuesta_cambio?.(null);
    this._limpiar_pulso();
    this.armado = false;
    this.secuencia_peticion += 1;

    this._establecer_estado(ESTADOS_VOZ.ERROR, `${motivo} (Rearme manual requerido)`);

    if (intentar_stop_remoto && requiere_stop && this.api_disponible) {
      await this.ejecutar_detener_prioritario(`${motivo} -> STOP preventivo`, {
        forzar_remoto_si_api: true
      });
    } else {
      this.movimiento_no_stop_activo = false;
      this.ultimo_codigo_activo = 9;
    }
  }

  async ejecutar_detener_prioritario(motivo = "DETENER prioritario", opciones = {}) {
    this._limpiar_pulso();
    this.secuencia_peticion += 1;
    const seq_stop = this.secuencia_peticion;

    this.ultimo_codigo_activo = 9;
    this.movimiento_no_stop_activo = false;

    const cmd_stop = this.comando_detener || { id_comando: 9, codigo: 9, nombre: "DETENER" };
    const es_remoto =
      (this.armado && !this.modo_local) ||
      Boolean(opciones.forzar_remoto_si_api && this.api_disponible);

    this.on_solicitud_comando?.({
      id_comando: cmd_stop.id_comando,
      codigo: 9,
      nombre: cmd_stop.nombre,
      modo: es_remoto ? "REMOTO" : "LOCAL",
      motivo
    });

    if (!es_remoto) {
      this.on_aceptacion_http?.({
        modo: "LOCAL",
        http_status: null,
        comando: cmd_stop.nombre,
        codigo: 9,
        detalle: `STOP local (${motivo}) — Sin envío HTTP`
      });
      this.on_log?.("STOP", `DETENER local: ${motivo}`);
      return true;
    }

    return await this._enviar_http_seguro(cmd_stop, seq_stop, true);
  }

  async _despachar_comando(cmd, motivo) {
    const cod = Number(cmd.codigo);
    if (!CODIGOS_PULSO_AUXILIAR.has(cod)) {
      this.ultimo_codigo_activo = cod;
      this.movimiento_no_stop_activo = cod !== 9;
    }

    if (this.modo_local) {
      this.on_solicitud_comando?.({
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "LOCAL",
        motivo
      });
      this.on_aceptacion_http?.({
        modo: "LOCAL",
        http_status: null,
        comando: cmd.nombre,
        codigo: cmd.codigo,
        detalle: "Simulado localmente (Activa Enviar a AWS para transmitir)"
      });
      this.on_log?.("LOCAL", `Confirmado en Modo Local -> ${cmd.nombre} (cód ${cmd.codigo})`);
      return true;
    }

    this.secuencia_peticion += 1;
    const seq_actual = this.secuencia_peticion;

    this.on_solicitud_comando?.({
      id_comando: cmd.id_comando,
      codigo: cmd.codigo,
      nombre: cmd.nombre,
      modo: "REMOTO",
      motivo
    });

    return await this._enviar_http_seguro(cmd, seq_actual, cod === 9);
  }

  async _enviar_http_seguro(cmd, seq_id, es_prioritario) {
    try {
      const resp = await this.api.enviar_movimiento(
        cmd.id_comando,
        main_config.id_vehiculo,
        config.origen_control
      );

      if (seq_id !== this.secuencia_peticion && !es_prioritario) {
        this.on_log?.("INFO", `Respuesta HTTP tardía descartada para ${cmd.nombre} (seq #${seq_id})`);
        return false;
      }

      this.on_rds_confirmado?.(true, false);
      this.on_aceptacion_http?.({
        modo: "REMOTO",
        http_status: resp.http_status || 201,
        comando: resp.comando || cmd.nombre,
        codigo: resp.codigo ?? cmd.codigo,
        id_historial: resp.id_historial,
        fecha_hora: resp.fecha_hora
      });
      this.on_log?.("REST", `HTTP ${resp.http_status || 201}: ${resp.comando || cmd.nombre} (cód ${resp.codigo ?? cmd.codigo})`);
      return true;
    } catch (error) {
      if (seq_id !== this.secuencia_peticion && !es_prioritario) {
        return false;
      }
      if (error?.is_db_error || error?.status === 500) {
        this.on_rds_confirmado?.(false, true);
      }
      this.on_aceptacion_http?.({
        modo: "ERROR",
        http_status: error?.status || 0,
        comando: cmd.nombre,
        codigo: cmd.codigo,
        detalle: error?.message || "Error de comunicación REST"
      });
      this.on_log?.("ERROR", `Fallo REST (${error?.message || "red"})`);

      if (!es_prioritario && this.armado && !this.modo_local) {
        await this.desarmar_por_fallo(`Error HTTP (${error?.status || "red"})`, true);
      }
      return false;
    }
  }

  _limpiar_pulso() {
    this.pulso_activo = false;
    if (this.timer_pulso !== null) {
      clearTimeout(this.timer_pulso);
      this.timer_pulso = null;
    }
  }

  _establecer_estado(estado, detalle) {
    this.estado_actual = estado;
    this.on_estado_sistema?.(estado, detalle, {
      modo_local: this.modo_local,
      armado: this.armado
    });
  }
}

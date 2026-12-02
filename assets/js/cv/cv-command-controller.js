/**
 * Controlador de Arbitraje Temporal, Máquina de Estados y Despacho Seguro para la pestaña Gestos.
 */
import { cv_config as config } from "./cv-config.js";

export const ESTADOS_CONTROL = {
  DESARMADO: "DESARMADO",
  LOCAL: "LOCAL",
  ARMADO: "ARMADO",
  ENVIANDO: "ENVIANDO",
  ERROR: "ERROR"
};

export class CvCommandController {
  constructor(api_client, callbacks = {}) {
    this.api = api_client;
    this.on_estado_sistema = callbacks.on_estado_sistema || null;
    this.on_progreso_estabilidad = callbacks.on_progreso_estabilidad || null;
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
    this.estado_actual = ESTADOS_CONTROL.DESARMADO;
    this.bloqueado_por_invitado = false;

    this.confirmacion_estable_ms = Number(config.control_seguro.confirmacion_estable_ms) || 250;
    this.perdida_o_ambiguedad_ms = Number(config.control_seguro.perdida_o_ambiguedad_ms) || 200;

    this.api_disponible = true;
    this.ws_disponible = true;

    this.simbolo_candidato = null;
    this.inicio_candidato_ms = 0;
    this.inicio_perdida_ms = 0;

    this.ultimo_simbolo_confirmado = "PUNO_DETENER";
    this.ultimo_codigo_activo = 9;
    this.movimiento_no_stop_activo = false;

    this.secuencia_peticion = 0;
    this.peticion_en_curso = false;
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
      this.comando_detener = { id_comando: 9, codigo: 9, nombre: "detener", activo: 1 };
      this.mapa_por_codigo.set(9, this.comando_detener);
    }
  }

  obtener_comando_por_codigo(codigo) {
    return this.mapa_por_codigo.get(Number(codigo)) || null;
  }

  iniciar() {
    this._reiniciar_filtros_temporales();
    this._recalcular_estado_sistema("Modo prueba local activo");
  }

  detener(motivo = "Detención solicitada") {
    this._reiniciar_filtros_temporales();
    this.ejecutar_detener_prioritario(motivo);
  }

  establecer_disponibilidad_red({ api = this.api_disponible, ws = this.ws_disponible } = {}) {
    this.api_disponible = Boolean(api);
    this.ws_disponible = Boolean(ws);

    if (this.armado && !this.modo_local && (!this.api_disponible || !this.ws_disponible)) {
      this.desarmar_por_fallo(
        !this.api_disponible
          ? "Servidor AWS dejó de estar disponible: envío desactivado"
          : "WebSocket WSS desconectado: envío desactivado"
      );
    }
  }

  establecer_modo_local(es_local) {
    const nuevo_local = Boolean(es_local);
    if (this.modo_local === nuevo_local) return;

    this.modo_local = nuevo_local;
    this.armado = false;
    this._reiniciar_filtros_temporales();
    this._recalcular_estado_sistema(
      this.modo_local
        ? "Modo prueba local activado (sin envío a AWS)"
        : "Modo remoto seleccionado (activa 'Enviar a AWS' para transmitir)"
    );
  }

  establecer_armado(habilitar) {
    const desea_armar = Boolean(habilitar);

    if (!desea_armar) {
      const estaba_en_movimiento = this.movimiento_no_stop_activo;
      this.armado = false;
      this._reiniciar_filtros_temporales();
      this._recalcular_estado_sistema("Envío a AWS desactivado");
      if (estaba_en_movimiento) {
        this.ejecutar_detener_prioritario("Envío desactivado manualmente");
      }
      return true;
    }

    if (this.bloqueado_por_invitado) {
      this.armado = false;
      this._establecer_estado(
        ESTADOS_CONTROL.ERROR,
        "Modo Invitado: inicia la prueba de 10 min o inicia sesión para enviar a AWS"
      );
      return false;
    }

    // Si activa Enviar a AWS estando en Modo Local, pasamos automáticamente a modo remoto armado
    if (this.modo_local) {
      this.modo_local = false;
    }

    if (!this.api_disponible || !this.ws_disponible) {
      this.armado = false;
      this._establecer_estado(
        ESTADOS_CONTROL.ERROR,
        "No se puede enviar a AWS: verifica que API AWS y WebSocket WSS estén conectados"
      );
      return false;
    }

    this.armado = true;
    this._reiniciar_filtros_temporales();
    this._recalcular_estado_sistema("Envío a AWS activo (control en tiempo real)");
    return true;
  }

  async desarmar_por_fallo(motivo = "Fallo de seguridad detectado", intentar_stop_remoto = true) {
    const estaba_armado_remoto = this.armado && !this.modo_local;
    const requiere_stop =
      estaba_armado_remoto && (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9);
    const ya_detenido_y_desarmado = !this.armado && !this.movimiento_no_stop_activo;

    this.armado = false;
    this._reiniciar_filtros_temporales();
    this.secuencia_peticion += 1;
    this.peticion_en_curso = false;

    this._establecer_estado(
      this.modo_local ? ESTADOS_CONTROL.LOCAL : ESTADOS_CONTROL.DESARMADO,
      motivo
    );

    if (ya_detenido_y_desarmado) {
      this.ultimo_codigo_activo = 9;
      this.ultimo_simbolo_confirmado = "PUNO_DETENER";
      return;
    }

    if (intentar_stop_remoto && requiere_stop && this.api_disponible && !this.bloqueado_por_invitado) {
      await this.ejecutar_detener_prioritario(`${motivo} -> Detener preventivo`, {
        forzar_remoto_si_api: true
      });
    } else {
      this.movimiento_no_stop_activo = false;
      this.ultimo_codigo_activo = 9;
      this.ultimo_simbolo_confirmado = "PUNO_DETENER";
    }
  }

  actualizar(evaluacion_bimanual, ahora_ms = performance.now()) {
    if (!evaluacion_bimanual) return;

    if (!this.armado && !this.modo_local) {
      this._reiniciar_filtros_temporales();
      return;
    }

    if (evaluacion_bimanual.es_prioritario && Number(evaluacion_bimanual.codigo) === 9) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(100, evaluacion_bimanual.simbolo);

      if (this.ultimo_codigo_activo !== 9 || this.movimiento_no_stop_activo) {
        this.ejecutar_detener_prioritario(evaluacion_bimanual.motivo || "Gesto prioritario Detener");
      }
      return;
    }

    if (evaluacion_bimanual.es_perdida_o_ambiguo) {
      this.simbolo_candidato = null;
      this.inicio_candidato_ms = 0;

      if (this.inicio_perdida_ms === 0) {
        this.inicio_perdida_ms = ahora_ms;
      }
      const transcurrido_perdida = ahora_ms - this.inicio_perdida_ms;
      const pct_perdida = Math.min(
        100,
        Math.round((transcurrido_perdida / this.perdida_o_ambiguedad_ms) * 100)
      );
      this.on_progreso_estabilidad?.(pct_perdida, evaluacion_bimanual.simbolo);

      if (
        transcurrido_perdida >= this.perdida_o_ambiguedad_ms &&
        (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9)
      ) {
        this.inicio_perdida_ms = ahora_ms;
        this.ejecutar_detener_prioritario(
          `Sin gesto claro durante ${this.perdida_o_ambiguedad_ms} ms`
        );
      }
      return;
    }

    this.inicio_perdida_ms = 0;
    const simbolo = evaluacion_bimanual.simbolo;

    if (simbolo !== this.simbolo_candidato) {
      this.simbolo_candidato = simbolo;
      this.inicio_candidato_ms = ahora_ms;
      this.on_progreso_estabilidad?.(10, simbolo);
      return;
    }

    const duracion_estable = ahora_ms - this.inicio_candidato_ms;
    const porcentaje = Math.min(
      100,
      Math.round((duracion_estable / this.confirmacion_estable_ms) * 100)
    );
    this.on_progreso_estabilidad?.(porcentaje, simbolo);

    if (duracion_estable < this.confirmacion_estable_ms) {
      return;
    }

    const codigo = Number(evaluacion_bimanual.codigo);
    if (simbolo === this.ultimo_simbolo_confirmado && codigo === this.ultimo_codigo_activo) {
      return;
    }

    this._despachar_transicion_confirmada(evaluacion_bimanual);
  }

  async ejecutar_detener_prioritario(motivo = "Detener prioritario", opciones = {}) {
    this.secuencia_peticion += 1;
    const seq_stop = this.secuencia_peticion;

    this.ultimo_simbolo_confirmado = "PUNO_DETENER";
    this.ultimo_codigo_activo = 9;
    this.movimiento_no_stop_activo = false;

    const cmd_stop = this.comando_detener || { id_comando: 9, codigo: 9, nombre: "detener" };

    this.on_solicitud_comando?.({
      simbolo: "DETENER_PRIORITARIO",
      id_comando: cmd_stop.id_comando,
      codigo: 9,
      nombre: cmd_stop.nombre,
      modo: this.modo_local && !opciones.forzar_remoto_si_api ? "LOCAL" : "REMOTO",
      motivo
    });

    const debe_enviar_remoto =
      !this.bloqueado_por_invitado &&
      ((this.armado && !this.modo_local) ||
        (opciones.forzar_remoto_si_api && this.api_disponible));

    if (!debe_enviar_remoto) {
      this.on_aceptacion_http?.({
        modo: "LOCAL",
        http_status: null,
        comando: cmd_stop.nombre,
        codigo: 9,
        detalle: `Detener local (${motivo})`
      });
      this.on_log?.("STOP", `Detener local aplicado: ${motivo}`);
      return;
    }

    await this._enviar_a_api_seguro(cmd_stop, seq_stop, true);
  }

  async _despachar_transicion_confirmada(evaluacion) {
    const codigo = Number(evaluacion.codigo);
    const cmd = this.obtener_comando_por_codigo(codigo);

    if (!cmd) {
      this.on_log?.(
        "WARN",
        `El gesto ${evaluacion.simbolo} no está habilitado para esta unidad`
      );
      return;
    }

    if (!this.armado && !this.modo_local) {
      this.on_solicitud_comando?.({
        simbolo: evaluacion.simbolo,
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "DESARMADO",
        motivo: "Gesto confirmado (envío desactivado)"
      });
      return;
    }

    this.ultimo_simbolo_confirmado = evaluacion.simbolo;
    this.ultimo_codigo_activo = codigo;
    this.movimiento_no_stop_activo = codigo !== 9;

    if (this.modo_local) {
      this._establecer_estado(
        ESTADOS_CONTROL.LOCAL,
        `Prueba local: ${cmd.nombre}`
      );
      this.on_solicitud_comando?.({
        simbolo: evaluacion.simbolo,
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "LOCAL",
        motivo: evaluacion.motivo
      });
      this.on_aceptacion_http?.({
        modo: "LOCAL",
        http_status: null,
        comando: cmd.nombre,
        codigo: cmd.codigo,
        detalle: "Simulado en modo local"
      });
      this.on_log?.(
        "LOCAL",
        `Confirmado (${this.confirmacion_estable_ms} ms): ${evaluacion.simbolo} -> ${cmd.nombre}`
      );
      return;
    }

    this.secuencia_peticion += 1;
    const seq_actual = this.secuencia_peticion;

    this.on_solicitud_comando?.({
      simbolo: evaluacion.simbolo,
      id_comando: cmd.id_comando,
      codigo: cmd.codigo,
      nombre: cmd.nombre,
      modo: "REMOTO",
      motivo: evaluacion.motivo
    });

    await this._enviar_a_api_seguro(cmd, seq_actual, codigo === 9);
  }

  async _enviar_a_api_seguro(cmd, seq_id, es_prioritario) {
    this.peticion_en_curso = true;
    const estado_previo = this.armado
      ? this.modo_local
        ? ESTADOS_CONTROL.LOCAL
        : ESTADOS_CONTROL.ARMADO
      : ESTADOS_CONTROL.DESARMADO;

    this._establecer_estado(ESTADOS_CONTROL.ENVIANDO, `Enviando orden: ${cmd.nombre}`);
    this.on_log?.(
      "REST",
      `POST /movimientos -> unidad #${config.id_vehiculo}, comando ${cmd.nombre}`
    );

    try {
      const resp = await this.api.enviar_movimiento(cmd.id_comando, config.id_vehiculo);

      if (seq_id !== this.secuencia_peticion && !es_prioritario) {
        return;
      }

      this.on_rds_confirmado?.(true);
      this.on_aceptacion_http?.({
        modo: "REMOTO",
        http_status: resp.http_status || 201,
        id_historial: resp.id_historial || null,
        comando: resp.comando || cmd.nombre,
        codigo: resp.codigo ?? cmd.codigo,
        fecha_hora: resp.fecha_hora || null
      });
      this.on_log?.(
        "HTTP",
        `Recibido por servidor: ${resp.comando || cmd.nombre}`
      );

      if (this.estado_actual === ESTADOS_CONTROL.ENVIANDO) {
        this._establecer_estado(
          estado_previo,
          `Orden enviada: ${resp.comando || cmd.nombre}`
        );
      }
    } catch (error) {
      if (seq_id !== this.secuencia_peticion && !es_prioritario) {
        return;
      }

      this.on_aceptacion_http?.({
        modo: "ERROR",
        http_status: error.status || 0,
        comando: cmd.nombre,
        codigo: cmd.codigo,
        detalle: error.message
      });
      this.on_log?.("ERROR", `Fallo al enviar (${cmd.nombre}): ${error.message}`);

      if (error.is_db_error) {
        this.on_rds_confirmado?.(false, true);
      }

      this.armado = false;
      this.movimiento_no_stop_activo = false;
      this._reiniciar_filtros_temporales();
      this._establecer_estado(
        ESTADOS_CONTROL.ERROR,
        `Envío desactivado por seguridad (${error.message})`
      );
    } finally {
      this.peticion_en_curso = false;
    }
  }

  _reiniciar_filtros_temporales() {
    this.simbolo_candidato = null;
    this.inicio_candidato_ms = 0;
    this.inicio_perdida_ms = 0;
    this.on_progreso_estabilidad?.(0, null);
  }

  _recalcular_estado_sistema(detalle = "") {
    if (!this.armado) {
      this._establecer_estado(
        this.modo_local ? ESTADOS_CONTROL.LOCAL : ESTADOS_CONTROL.DESARMADO,
        detalle || (this.modo_local ? "Modo prueba local" : "Envío desactivado")
      );
      return;
    }
    this._establecer_estado(
      this.modo_local ? ESTADOS_CONTROL.LOCAL : ESTADOS_CONTROL.ARMADO,
      detalle
    );
  }

  _establecer_estado(nuevo_estado, detalle = "") {
    this.estado_actual = nuevo_estado;
    this.on_estado_sistema?.(this.estado_actual, detalle, {
      modo_local: this.modo_local,
      armado: this.armado
    });
  }
}

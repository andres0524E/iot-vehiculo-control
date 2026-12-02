/**
 * Controlador de Arbitraje Temporal, Máquina de Estados y Despacho Seguro (Puntos 5.4, 6.1–6.3, 7.3–7.5, 9.2–9.3).
 *
 * Responsabilidad única (Sin dependencia directa del DOM):
 * - Estados deterministas: DESARMADO | LOCAL | ARMADO | ENVIANDO | ERROR.
 * - Inicia en modo LOCAL y DESARMADO por defecto.
 * - Filtro temporal de confirmación de gesto estable (250 ms configurables).
 * - Temporizador de pérdida de seguimiento o gesto ambiguo (200 ms configurables) -> dispara DETENER (código 9).
 * - Prioridad inmediata para DETENER (botón manual, tecla Espacio o gesto AMBOS_PUNOS / PUNO_DETENER).
 * - Evita envíos por fotograma: sólo envía en transiciones estables confirmadas.
 * - Ante error HTTP, desconexión WSS, cierre de cámara o pestaña oculta: desarma inmediatamente,
 *   invalida solicitudes en vuelo (secuencia monotónica), intenta enviar STOP si REST sigue disponible
 *   y exige rearme manual (jamás reenvía comandos pendientes tras reconectar).
 */
import { config } from "./config.js";

export const ESTADOS_CONTROL = {
  DESARMADO: "DESARMADO",
  LOCAL: "LOCAL",
  ARMADO: "ARMADO",
  ENVIANDO: "ENVIANDO",
  ERROR: "ERROR"
};

export class CommandController {
  constructor(api_client, callbacks = {}) {
    this.api = api_client;
    this.on_estado_sistema = callbacks.on_estado_sistema || null;
    this.on_progreso_estabilidad = callbacks.on_progreso_estabilidad || null;
    this.on_solicitud_comando = callbacks.on_solicitud_comando || null;
    this.on_aceptacion_http = callbacks.on_aceptacion_http || null;
    this.on_log = callbacks.on_log || null;
    this.on_rds_confirmado = callbacks.on_rds_confirmado || null;

    // Catálogo indexado por código numérico (1..15)
    this.catalogo = [];
    this.mapa_por_codigo = new Map();
    this.comando_detener = null;
    this.configurar_catalogo(config.catalogo_respaldo);

    // Configuración de modo y tiempos
    this.modo_local = Boolean(config.control_seguro.iniciar_modo_local);
    this.armado = Boolean(config.control_seguro.iniciar_armado);
    this.estado_actual = ESTADOS_CONTROL.DESARMADO;

    this.confirmacion_estable_ms = Number(config.control_seguro.confirmacion_estable_ms) || 250;
    this.perdida_o_ambiguedad_ms = Number(config.control_seguro.perdida_o_ambiguedad_ms) || 200;

    // Disponibilidad de red para permitir armar envío remoto
    this.api_disponible = false;
    this.ws_disponible = false;

    // Seguimiento temporal del candidato
    this.simbolo_candidato = null;
    this.inicio_candidato_ms = 0;
    this.inicio_perdida_ms = 0;

    // Estado del último movimiento confirmado/activo
    this.ultimo_simbolo_confirmado = "PUNO_DETENER";
    this.ultimo_codigo_activo = 9;
    this.movimiento_no_stop_activo = false;

    // Control de concurrencia HTTP (invalida respuestas tardías tras STOP)
    this.secuencia_peticion = 0;
    this.peticion_en_curso = false;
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
    this._recalcular_estado_sistema("Controlador inicializado en estado seguro");
  }

  detener(motivo = "Detención solicitada") {
    this._reiniciar_filtros_temporales();
    this.ejecutar_detener_prioritario(motivo);
  }

  establecer_disponibilidad_red({ api = this.api_disponible, ws = this.ws_disponible } = {}) {
    this.api_disponible = Boolean(api);
    this.ws_disponible = Boolean(ws);

    // Si estaba armado para envío remoto y se cae API o WSS, desarmar inmediatamente (Punto 6.2 y 171)
    if (this.armado && !this.modo_local && (!this.api_disponible || !this.ws_disponible)) {
      this.desarmar_por_fallo(
        !this.api_disponible
          ? "API AWS dejó de estar disponible: envío remoto desarmado"
          : "WebSocket WSS desconectado: envío remoto desarmado"
      );
    }
  }

  establecer_modo_local(es_local) {
    const nuevo_local = Boolean(es_local);
    if (this.modo_local === nuevo_local) return;

    // Al cambiar entre modo local y remoto siempre exigimos rearme explícito y emitimos STOP preventivo
    this.modo_local = nuevo_local;
    this.armado = false;
    this._reiniciar_filtros_temporales();
    this._recalcular_estado_sistema(
      this.modo_local
        ? "Modo Simulación Local activado (sin envío HTTP a AWS)"
        : "Modo Remoto AWS seleccionado (DESARMADO: habilita envío explícitamente)"
    );
  }

  establecer_armado(habilitar) {
    const desea_armar = Boolean(habilitar);

    if (!desea_armar) {
      const estaba_en_movimiento = this.movimiento_no_stop_activo;
      this.armado = false;
      this._reiniciar_filtros_temporales();
      this._recalcular_estado_sistema("Sistema DESARMADO manualmente");
      if (estaba_en_movimiento) {
        this.ejecutar_detener_prioritario("Desarme manual con movimiento activo");
      }
      return true;
    }

    // Si quiere armar en modo remoto AWS, verificar que API y WSS estén en línea (Punto 171)
    if (!this.modo_local && (!this.api_disponible || !this.ws_disponible)) {
      this.armado = false;
      this._establecer_estado(
        ESTADOS_CONTROL.ERROR,
        "No se puede habilitar envío remoto: verifica que API AWS y WebSocket WSS estén en línea"
      );
      return false;
    }

    this.armado = true;
    this._reiniciar_filtros_temporales();
    this._recalcular_estado_sistema(
      this.modo_local
        ? "Simulación LOCAL habilitada (validación geométrica sin red)"
        : "Envío REMOTO AWS ARMADO (transiciones estables enviarán POST /movimientos)"
    );
    return true;
  }

  /**
   * Desarma el control ante fallo de red, cierre de cámara o pérdida de visibilidad de página (Puntos 6.2 y 168).
   */
  async desarmar_por_fallo(motivo = "Fallo de seguridad detectado", intentar_stop_remoto = true) {
    const estaba_armado_remoto = this.armado && !this.modo_local;
    const requiere_stop =
      estaba_armado_remoto && (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9);
    const ya_detenido_y_desarmado = !this.armado && !this.movimiento_no_stop_activo;

    this.armado = false;
    this._reiniciar_filtros_temporales();
    // Invalidar cualquier respuesta HTTP previa en vuelo
    this.secuencia_peticion += 1;
    this.peticion_en_curso = false;

    this._establecer_estado(ESTADOS_CONTROL.DESARMADO, `${motivo} (Rearme manual requerido)`);

    if (ya_detenido_y_desarmado) {
      this.ultimo_codigo_activo = 9;
      this.ultimo_simbolo_confirmado = "PUNO_DETENER";
      return;
    }

    if (intentar_stop_remoto && requiere_stop && this.api_disponible) {
      await this.ejecutar_detener_prioritario(`${motivo} -> STOP preventivo`, {
        forzar_remoto_si_api: true
      });
    } else {
      this.movimiento_no_stop_activo = false;
      this.ultimo_codigo_activo = 9;
      this.ultimo_simbolo_confirmado = "PUNO_DETENER";
    }
  }

  /**
   * Procesa el resultado geométrico de cada fotograma aplicando filtro temporal de 250 ms
   * y temporizador de pérdida/ambigüedad de 200 ms (Puntos 5.4, 6.3, 9.2).
   */
  actualizar(evaluacion_bimanual, ahora_ms = performance.now()) {
    if (!evaluacion_bimanual) return;

    if (!this.armado && !this.modo_local) {
      this._reiniciar_filtros_temporales();
      return;
    }

    // 1. Prioridad inmediata: Ambos puños, puño individual o conflicto bimanual -> DETENER sin esperar 250 ms
    if (evaluacion_bimanual.es_prioritario && Number(evaluacion_bimanual.codigo) === 9) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(100, evaluacion_bimanual.simbolo);

      if (this.ultimo_codigo_activo !== 9 || this.movimiento_no_stop_activo) {
        this.ejecutar_detener_prioritario(evaluacion_bimanual.motivo || "Gesto prioritario DETENER");
      }
      return;
    }

    // 2. Pérdida de seguimiento o gesto ambiguo -> cuenta hacia 200 ms para disparar DETENER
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
          `Pérdida de seguimiento / ambigüedad >= ${this.perdida_o_ambiguedad_ms} ms`
        );
      }
      return;
    }

    // 3. Gesto válido y claro: reiniciar contador de pérdida y evaluar estabilidad de 250 ms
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

    // Gesto confirmado tras >= 250 ms estables: evitar re-enviar en cada fotograma si ya es el comando activo
    const codigo = Number(evaluacion_bimanual.codigo);
    if (simbolo === this.ultimo_simbolo_confirmado && codigo === this.ultimo_codigo_activo) {
      return;
    }

    this._despachar_transicion_confirmada(evaluacion_bimanual);
  }

  /**
   * Ejecuta DETENER (código 9) con prioridad absoluta (Puntos 5.4, 6.3, 7.5).
   * Invalida cualquier solicitud HTTP previa en vuelo.
   */
  async ejecutar_detener_prioritario(motivo = "DETENER prioritario", opciones = {}) {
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
      (this.armado && !this.modo_local) ||
      (opciones.forzar_remoto_si_api && this.api_disponible);

    if (!debe_enviar_remoto) {
      this.on_aceptacion_http?.({
        modo: "LOCAL",
        http_status: null,
        comando: cmd_stop.nombre,
        codigo: 9,
        detalle: `STOP local registrado (${motivo}) — Sin envío HTTP`
      });
      this.on_log?.("STOP", `DETENER local aplicado: ${motivo}`);
      return;
    }

    await this._enviar_a_api_seguro(cmd_stop, seq_stop, true, motivo);
  }

  async _despachar_transicion_confirmada(evaluacion) {
    const codigo = Number(evaluacion.codigo);
    const cmd = this.obtener_comando_por_codigo(codigo);

    if (!cmd) {
      this.on_log?.(
        "WARN",
        `El gesto ${evaluacion.simbolo} (cód ${codigo}) no está habilitado en el catálogo activo`
      );
      return;
    }

    // Si el sistema está DESARMADO, sólo informamos detección visual sin activar comando
    if (!this.armado && !this.modo_local) {
      this.on_solicitud_comando?.({
        simbolo: evaluacion.simbolo,
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "DESARMADO",
        motivo: "Gesto confirmado (envío bloqueado por estado DESARMADO)"
      });
      return;
    }

    this.ultimo_simbolo_confirmado = evaluacion.simbolo;
    this.ultimo_codigo_activo = codigo;
    this.movimiento_no_stop_activo = codigo !== 9;

    // Modo Simulación Local (Puntos 3.2, 5.3, 6.1)
    if (this.modo_local) {
      this._establecer_estado(
        ESTADOS_CONTROL.LOCAL,
        `Simulación local: ${cmd.nombre} (cód ${cmd.codigo})`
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
        detalle: "Simulado localmente (Habilita Modo Remoto + Armar para enviar a AWS)"
      });
      this.on_log?.(
        "LOCAL",
        `Transición confirmada (${this.confirmacion_estable_ms} ms): ${evaluacion.simbolo} -> ${cmd.nombre} (cód ${cmd.codigo})`
      );
      return;
    }

    // Modo Remoto ARMADO -> Enviar POST /movimientos a AWS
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

    await this._enviar_a_api_seguro(cmd, seq_actual, codigo === 9, evaluacion.motivo);
  }

  async _enviar_a_api_seguro(cmd, seq_id, es_prioritario, motivo = "") {
    this.peticion_en_curso = true;
    const estado_previo = this.armado
      ? this.modo_local
        ? ESTADOS_CONTROL.LOCAL
        : ESTADOS_CONTROL.ARMADO
      : ESTADOS_CONTROL.DESARMADO;

    this._establecer_estado(
      ESTADOS_CONTROL.ENVIANDO,
      `POST /movimientos -> ${cmd.nombre} (id=${cmd.id_comando}, cód=${cmd.codigo})`
    );
    this.on_log?.(
      "REST",
      `Solicitando POST /movimientos: { id_vehiculo: ${config.id_vehiculo}, id_comando: ${cmd.id_comando}, origen: "${config.origen_control}" }`
    );

    try {
      const resp = await this.api.enviar_movimiento(
        cmd.id_comando,
        config.id_vehiculo,
        config.origen_control
      );

      // Si durante el vuelo ocurrió un STOP prioritario o nueva orden, ignorar respuesta tardía (Punto 7.5)
      if (seq_id !== this.secuencia_peticion && !es_prioritario) {
        this.on_log?.("INFO", `Respuesta HTTP tardía ignorada para ${cmd.nombre} (seq #${seq_id})`);
        return;
      }

      this.on_rds_confirmado?.(true);
      this.on_aceptacion_http?.({
        modo: "REMOTO",
        http_status: resp.http_status || 201,
        id_historial: resp.id_historial || null,
        comando: resp.comando || cmd.nombre,
        codigo: resp.codigo ?? cmd.codigo,
        fecha_hora: resp.fecha_hora || null,
        detalle: `Aceptado por API AWS (HTTP ${resp.http_status || 201}) · ID Historial: ${resp.id_historial ?? "N/A"} (No implica ejecución física)`
      });
      this.on_log?.(
        "HTTP",
        `HTTP ${resp.http_status || 201} Aceptado: ${resp.comando || cmd.nombre} (cód ${resp.codigo ?? cmd.codigo}, id_historial=${resp.id_historial ?? "N/A"})`
      );

      if (this.estado_actual === ESTADOS_CONTROL.ENVIANDO) {
        this._establecer_estado(
          estado_previo,
          `Orden aceptada por API: ${resp.comando || cmd.nombre}`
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
        detalle: `Fallo HTTP ${error.status || "RED"}: ${error.message}`
      });
      this.on_log?.("ERROR", `Fallo en POST /movimientos (${cmd.nombre}): ${error.message}`);

      if (error.is_db_error) {
        this.on_rds_confirmado?.(false, true);
      }

      // Ante error HTTP en modo remoto: desarmar y exigir rearme manual (Puntos 6.2, 12.4, 168)
      this.armado = false;
      this.movimiento_no_stop_activo = false;
      this._reiniciar_filtros_temporales();
      this._establecer_estado(
        ESTADOS_CONTROL.ERROR,
        `Error HTTP (${error.status || "Red"}): envío desarmado por seguridad. Rearme manual requerido.`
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
        detalle || (this.modo_local ? "Modo Simulación Local activo" : "Sistema DESARMADO")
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

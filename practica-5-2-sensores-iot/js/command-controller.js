/**
 * Controlador de Arbitraje Temporal, Máquina de Estados y Despacho Seguro (Puntos 5.3–5.4, 6.1–6.3, 9.2).
 *
 * Responsabilidad única (Sin dependencia del DOM):
 * - Estados deterministas: DESARMADO | LOCAL | ARMADO | ENVIANDO | ERROR.
 * - Inicia en modo LOCAL y DESARMADO por defecto.
 * - Exige habilitación mantenida para ejecutar inclinaciones, rotaciones o sacudidas, y exige
 *   pasar por posición NEUTRAL antes de aceptar órdenes tras activar habilitación, sacudida o error.
 * - Suspende orientación durante el reconocimiento de sacudida vertical y emite STOP automático al terminar
 *   el pulso simulado (500 ms).
 * - Ante fallo HTTP/WSS, pérdida de sensores, pantalla oculta o liberación de habilitación: desarma,
 *   invalida solicitudes tardías y emite DETENER prioritario si hay canal disponible.
 */
import { config } from "./config.js";

export const ESTADOS_CONTROL = {
  DESARMADO: "DESARMADO",
  LOCAL: "LOCAL",
  ARMADO: "ARMADO",
  ENVIANDO: "ENVIANDO",
  ERROR: "ERROR"
};

const CODIGOS_PULSO_AUXILIAR = new Set([10, 11, 13, 14, 15]);

export class CommandController {
  constructor(command_adapter, callbacks = {}) {
    this.adapter = command_adapter;
    this.on_estado_sistema = callbacks.on_estado_sistema || null;
    this.on_progreso_estabilidad = callbacks.on_progreso_estabilidad || null;
    this.on_solicitud_comando = callbacks.on_solicitud_comando || null;
    this.on_aceptacion_http = callbacks.on_aceptacion_http || null;
    this.on_log = callbacks.on_log || null;
    this.on_rds_confirmado = callbacks.on_rds_confirmado || null;
    this.on_estado_habilitacion = callbacks.on_estado_habilitacion || null;

    this.catalogo = [];
    this.mapa_por_codigo = new Map();
    this.comando_detener = null;
    this.configurar_catalogo(config.catalogo_respaldo);

    this.modo_local = Boolean(config.control_seguro.iniciar_modo_local);
    this.armado = Boolean(config.control_seguro.iniciar_armado);
    this.estado_actual = ESTADOS_CONTROL.DESARMADO;
    this.ultimo_error_armado = "";

    this.confirmacion_estable_ms = Number(config.control_seguro.confirmacion_estable_ms) || 250;
    this.cooldown_transicion_ms = Number(config.control_seguro.cooldown_transicion_ms) || 450;
    this.confirmacion_neutral_ms = Number(config.control_seguro.confirmacion_neutral_ms) || 160;
    this.debounce_tactil_ms = Number(config.control_seguro.debounce_tactil_ms) || 350;
    this.pulso_simulado_ms = Number(config.sacudida.pulso_simulado_ms) || 2000;

    this.api_disponible = false;
    this.ws_disponible = false;
    this.sensores_listos = false;

    // Habilitación mantenida y guarda de neutralidad
    this.habilitacion_mantenida = false;
    this.requiere_neutral = true;
    this.pausa_orientacion_hasta_ms = 0;
    this.ultimo_mov_vertical_ms = -Infinity;

    // Filtro de confirmación de orientación y márgenes anti-rebote
    this.simbolo_candidato = null;
    this.inicio_candidato_ms = 0;
    this.inicio_neutral_ms = 0;
    this.ultimo_despacho_movimiento_ms = -Infinity;
    this.ultimo_tactil_ms = -Infinity;
    this.ultimo_tactil_codigo = null;

    // Seguimiento de comando activo y pulso de sacudida
    this.ultimo_simbolo_confirmado = "NEUTRAL";
    this.ultimo_codigo_activo = 9;
    this.movimiento_no_stop_activo = false;
    this.timer_pulso_sacudida = null;
    this.pulso_sacudida_activo = false;

    // Secuencia monotónica HTTP para ignorar respuestas tardías tras STOP/fallo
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
    this._reiniciar_filtros_temporales();
    this._notificar_habilitacion();
    this._recalcular_estado_sistema("Iniciado en modo LOCAL y DESARMADO");
  }

  detener(motivo = "Detención prioritaria solicitada") {
    this._limpiar_pulso_sacudida();
    this._reiniciar_filtros_temporales();
    this.requiere_neutral = true;
    this.pausa_orientacion_hasta_ms = 0;
    this.ultimo_mov_vertical_ms = -Infinity;
    this._notificar_habilitacion();
    return this.ejecutar_detener_prioritario(motivo);
  }

  establecer_sensores_activos(activos) {
    this.sensores_listos = Boolean(activos);
    if (!this.sensores_listos && !this.modo_local && this.armado) {
      this.desarmar_por_fallo("Sensores desactivados o sin lecturas", true);
    }
  }

  establecer_disponibilidad_red({ api = this.api_disponible, ws = this.ws_disponible } = {}) {
    this.api_disponible = Boolean(api);
    this.ws_disponible = Boolean(ws);

    if (this.armado && !this.modo_local && (!this.api_disponible || !this.ws_disponible)) {
      this.desarmar_por_fallo(
        !this.api_disponible
          ? "API AWS dejó de estar disponible: envío remoto desarmado"
          : "WebSocket WSS desconectado: envío remoto desarmado",
        !this.api_disponible ? false : false
      );
    }
  }

  establecer_modo_local(es_local) {
    const nuevo_local = Boolean(es_local);
    if (this.modo_local === nuevo_local) return;

    const estaba_armado_remoto = !this.modo_local && this.armado;
    this._limpiar_pulso_sacudida();
    this.modo_local = nuevo_local;
    this.armado = false;
    this.requiere_neutral = true;
    this._reiniciar_filtros_temporales();
    this._notificar_habilitacion();

    if (estaba_armado_remoto && this.api_disponible) {
      this.ejecutar_detener_prioritario("Cambio a Modo Local -> STOP preventivo", {
        forzar_remoto_si_api: true
      });
    }

    this._recalcular_estado_sistema(
      this.modo_local
        ? "Modo Simulación Local activado (sin envío HTTP a AWS)"
        : "Modo Remoto AWS seleccionado (DESARMADO: habilita envío explícitamente)"
    );
  }

  establecer_armado(habilitar, opciones = {}) {
    const desea_armar = Boolean(habilitar);

    if (!desea_armar) {
      const estaba_en_movimiento = this.movimiento_no_stop_activo;
      const estaba_remoto = !this.modo_local;
      this.ultimo_error_armado = "";
      this._limpiar_pulso_sacudida();
      this.armado = false;
      this.requiere_neutral = true;
      this._reiniciar_filtros_temporales();
      this._notificar_habilitacion();
      this._recalcular_estado_sistema("Sistema DESARMADO manualmente");
      if (estaba_en_movimiento) {
        this.ejecutar_detener_prioritario("Desarme manual con movimiento activo", {
          forzar_remoto_si_api: estaba_remoto
        });
      }
      return true;
    }

    const sera_remoto = !this.modo_local || !opciones.mantener_modo_local;

    if (sera_remoto && !this.api_disponible) {
      this.armado = false;
      this.ultimo_error_armado = "API AWS no disponible: espera a que el indicador API esté en verde.";
      this._establecer_estado(ESTADOS_CONTROL.ERROR, this.ultimo_error_armado);
      return false;
    }

    if (sera_remoto && !this.ws_disponible) {
      this.armado = false;
      this.ultimo_error_armado = "WebSocket WSS desconectado: espera a que WS esté en línea.";
      this._establecer_estado(ESTADOS_CONTROL.ERROR, this.ultimo_error_armado);
      return false;
    }

    if (sera_remoto && !this.sensores_listos && !opciones.permitir_sin_sensores_fisicos) {
      this.armado = false;
      this.ultimo_error_armado =
        "Primero pulsa 'Activar Sensores' en tu teléfono antes de activar Enviar a AWS.";
      this._establecer_estado(ESTADOS_CONTROL.ERROR, this.ultimo_error_armado);
      return false;
    }

    if (sera_remoto) {
      this.modo_local = false;
    }

    this.ultimo_error_armado = "";
    this.armado = true;
    this.requiere_neutral = true;
    this._reiniciar_filtros_temporales();
    this._notificar_habilitacion();
    this._recalcular_estado_sistema(
      this.modo_local
        ? "Simulación LOCAL lista (mantén presionado y vuelve a neutral)"
        : "Envío REMOTO AWS ARMADO (mantén presionado en neutral para mover)"
    );
    return true;
  }

  /**
   * Habilitación mantenida ("dead-man switch"): al soltar detiene inmediatamente.
   */
  establecer_habilitacion_mantenida(presionado) {
    const activo = Boolean(presionado);
    if (this.habilitacion_mantenida === activo) return;

    this.habilitacion_mantenida = activo;

    if (!activo) {
      this._limpiar_pulso_sacudida();
      this._reiniciar_filtros_temporales();
      this.requiere_neutral = true;
      this.pausa_orientacion_hasta_ms = 0;
      this.ultimo_mov_vertical_ms = -Infinity;
      this._notificar_habilitacion();
      if (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9) {
        this.ejecutar_detener_prioritario("Habilitación mantenida liberada");
      }
      return;
    }

    // Al comenzar a mantener presionado exigimos pasar primero por neutral (Punto 5.4 / Prompt)
    this.requiere_neutral = true;
    this._reiniciar_filtros_temporales();
    this._notificar_habilitacion();
  }

  async desarmar_por_fallo(motivo = "Fallo de seguridad detectado", intentar_stop_remoto = true) {
    const estaba_armado_remoto = this.armado && !this.modo_local;
    const requiere_stop =
      estaba_armado_remoto && (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9);
    this._limpiar_pulso_sacudida();
    this.armado = false;
    this.habilitacion_mantenida = false;
    this.requiere_neutral = true;
    this.pausa_orientacion_hasta_ms = 0;
    this.ultimo_mov_vertical_ms = -Infinity;
    this._reiniciar_filtros_temporales();
    this._notificar_habilitacion();

    this.secuencia_peticion += 1;
    this.peticion_en_curso = false;

    this._establecer_estado(ESTADOS_CONTROL.DESARMADO, `${motivo} (Rearme manual requerido)`);

    if (intentar_stop_remoto && requiere_stop && this.api_disponible) {
      await this.ejecutar_detener_prioritario(`${motivo} -> STOP preventivo`, {
        forzar_remoto_si_api: true
      });
    } else {
      this.movimiento_no_stop_activo = false;
      this.ultimo_codigo_activo = 9;
      this.ultimo_simbolo_confirmado = "NEUTRAL";
    }
  }

  /**
   * Ciclo principal de arbitraje por muestra sensorial (orientación + sacudida).
   */
  actualizar({ orientacion_eval = null, sacudida_eval = null } = {}, ahora_ms = performance.now()) {
    // 1. Si una lectura de orientación viene inválida o atrasada -> DETENER seguro y exigir neutral
    if (orientacion_eval && orientacion_eval.es_invalido) {
      this._reiniciar_filtros_temporales();
      this.requiere_neutral = true;
      this._notificar_habilitacion();
      this.on_progreso_estabilidad?.(100, orientacion_eval.simbolo);
      if (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9) {
        this.ejecutar_detener_prioritario(orientacion_eval.motivo || "Datos de sensor inválidos");
      }
      return;
    }

    const a_vert_abs = Math.abs(Number(sacudida_eval?.a_vertical_mundo) || 0);
    if (a_vert_abs >= 1.2) {
      this.ultimo_mov_vertical_ms = ahora_ms;
    }

    // 2. Actualizar bloqueo por neutralidad solo cuando ya concluyó el pulso/frenado de sacudida
    const en_bloqueo_post_sacudida =
      this.pulso_sacudida_activo ||
      this.timer_pulso_sacudida !== null ||
      Boolean(sacudida_eval?.en_reconocimiento) ||
      Boolean(sacudida_eval?.bloqueado) ||
      ahora_ms < this.pausa_orientacion_hasta_ms;

    if (this.requiere_neutral && orientacion_eval?.es_neutral && !en_bloqueo_post_sacudida) {
      this.requiere_neutral = false;
      this._notificar_habilitacion();
    }

    // 3. Si la habilitación mantenida está suelta o el control está desarmado en modo remoto -> no despacha movimientos
    if (!this.habilitacion_mantenida || (!this.armado && !this.modo_local)) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(0, orientacion_eval?.simbolo || null);
      return;
    }

    // 4. Pulso activo o reconocimiento de sacudida vertical suspende inclinación/conflicto (Punto 5.4)
    if (this.pulso_sacudida_activo || this.timer_pulso_sacudida !== null) {
      return;
    }

    if (sacudida_eval?.en_reconocimiento) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(50, "RECONOCIENDO_SACUDIDA");
      return;
    }

    // 5. Sacudida vertical confirmada (primera fase + frenado) -> pulso simulado 2000 ms -> DETENER
    if (sacudida_eval?.detectado && sacudida_eval.codigo) {
      if (this.requiere_neutral) {
        this.on_log?.("WARN", "Sacudida ignorada: lleva el teléfono a neutral antes de volver a mover.");
        return;
      }
      this._reiniciar_filtros_temporales();
      this.requiere_neutral = true;
      this.pulso_sacudida_activo = true;
      this.pausa_orientacion_hasta_ms = ahora_ms + this.pulso_simulado_ms + 900;
      this._notificar_habilitacion();
      this.on_progreso_estabilidad?.(100, sacudida_eval.simbolo);

      this._despachar_pulso_sacudida(sacudida_eval);
      return;
    }

    // 6. Conflicto prioritario entre ejes -> DETENER inmediato y exigir neutral
    if (orientacion_eval?.conflicto) {
      this._limpiar_pulso_sacudida();
      this._reiniciar_filtros_temporales();
      this.requiere_neutral = true;
      this._notificar_habilitacion();
      this.on_progreso_estabilidad?.(100, "CONFLICTO_EJES");
      if (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9) {
        this.ejecutar_detener_prioritario(orientacion_eval.motivo);
      }
      return;
    }

    // 7. Si exige regresar a neutral tras habilitar o tras una sacudida
    if (this.requiere_neutral) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(0, orientacion_eval?.simbolo || null);
      return;
    }

    if (!orientacion_eval) return;

    // 8. Retorno a neutral -> breve anti-parpadeo (160 ms) mientras se mantiene pulsado
    if (orientacion_eval.es_neutral) {
      this.simbolo_candidato = null;
      this.inicio_candidato_ms = 0;

      if (this.movimiento_no_stop_activo || this.ultimo_codigo_activo !== 9) {
        if (!this.inicio_neutral_ms) {
          this.inicio_neutral_ms = ahora_ms;
        }
        const duracion_neutral = ahora_ms - this.inicio_neutral_ms;
        if (duracion_neutral < this.confirmacion_neutral_ms) {
          const pct_neutral = Math.min(99, Math.round((duracion_neutral / this.confirmacion_neutral_ms) * 100));
          this.on_progreso_estabilidad?.(pct_neutral, "NEUTRAL");
          return;
        }
        this.inicio_neutral_ms = 0;
        this.on_progreso_estabilidad?.(100, "NEUTRAL");
        this.ejecutar_detener_prioritario("Teléfono en posición neutral");
        return;
      }

      this.inicio_neutral_ms = 0;
      this.on_progreso_estabilidad?.(100, "NEUTRAL");
      return;
    }

    // 9. Banda intermedia (ni neutral ni activado) -> detiene movimiento previo de forma segura
    if (orientacion_eval.es_ambiguo) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(0, orientacion_eval.simbolo);
      return;
    }

    // Evita disparar inclinaciones de avance/retroceso durante movimiento vertical o recién terminada una sacudida
    if (
      a_vert_abs >= 1.2 ||
      ahora_ms - this.ultimo_mov_vertical_ms < 450 ||
      sacudida_eval?.bloqueado ||
      ahora_ms < this.pausa_orientacion_hasta_ms
    ) {
      this._reiniciar_filtros_temporales();
      this.on_progreso_estabilidad?.(0, orientacion_eval.simbolo);
      return;
    }

    // 10. Filtro temporal de estabilidad (250 ms configurables) y margen anti-rebote para inclinación/rotación
    this.inicio_neutral_ms = 0;
    const simbolo = orientacion_eval.simbolo;
    if (simbolo !== this.simbolo_candidato) {
      this.simbolo_candidato = simbolo;
      this.inicio_candidato_ms = ahora_ms;
      this.on_progreso_estabilidad?.(10, simbolo);
      return;
    }

    const duracion_estable = ahora_ms - this.inicio_candidato_ms;
    const pct = Math.min(100, Math.round((duracion_estable / this.confirmacion_estable_ms) * 100));
    this.on_progreso_estabilidad?.(pct, simbolo);

    if (duracion_estable < this.confirmacion_estable_ms) {
      return;
    }

    const codigo = Number(orientacion_eval.codigo);
    if (simbolo === this.ultimo_simbolo_confirmado && codigo === this.ultimo_codigo_activo) {
      return;
    }

    if (ahora_ms - this.ultimo_despacho_movimiento_ms < this.cooldown_transicion_ms) {
      this.on_progreso_estabilidad?.(95, simbolo);
      return;
    }

    this.ultimo_despacho_movimiento_ms = ahora_ms;
    this._despachar_transicion_confirmada({
      simbolo,
      codigo,
      motivo: orientacion_eval.motivo
    });
  }

  /**
   * Ejecuta controles táctiles restantes del catálogo (LED, Sonido, Giros 90°, Vuelta 360°, respaldo brazo).
   */
  async ejecutar_comando_tactil(codigo, descripcion_origen = "Control táctil") {
    const cod_num = Number(codigo);
    const cmd = this.obtener_comando_por_codigo(cod_num);
    if (!cmd) {
      this.on_log?.("WARN", `Comando cód ${codigo} no disponible en el catálogo activo`);
      return;
    }
    if (cod_num === 9) {
      await this.detener("Botón Detener presionado");
      return;
    }
    const ahora = performance.now();
    if (this.ultimo_tactil_codigo === cod_num && ahora - this.ultimo_tactil_ms < this.debounce_tactil_ms) {
      return;
    }
    this.ultimo_tactil_ms = ahora;
    this.ultimo_tactil_codigo = cod_num;
    this._limpiar_pulso_sacudida();
    await this._despachar_transicion_confirmada({
      simbolo: `TACTIL_${cmd.codigo}`,
      codigo: cmd.codigo,
      motivo: descripcion_origen
    });
  }

  async _despachar_pulso_sacudida(sacudida_eval) {
    this._limpiar_pulso_sacudida();
    this.pulso_sacudida_activo = true;
    await this._despachar_transicion_confirmada({
      simbolo: sacudida_eval.simbolo,
      codigo: sacudida_eval.codigo,
      motivo: sacudida_eval.motivo
    });

    if (!this.pulso_sacudida_activo || !this.habilitacion_mantenida) {
      return;
    }

    this.timer_pulso_sacudida = setTimeout(() => {
      this.timer_pulso_sacudida = null;
      this.pulso_sacudida_activo = false;
      this.requiere_neutral = true;
      this.pausa_orientacion_hasta_ms = performance.now() + 700;
      this._notificar_habilitacion();
      this.ejecutar_detener_prioritario(`Fin de pulso de sacudida (${this.pulso_simulado_ms} ms)`);
    }, this.pulso_simulado_ms);
  }

  _limpiar_pulso_sacudida() {
    this.pulso_sacudida_activo = false;
    if (this.timer_pulso_sacudida !== null) {
      clearTimeout(this.timer_pulso_sacudida);
      this.timer_pulso_sacudida = null;
    }
  }

  async ejecutar_detener_prioritario(motivo = "DETENER prioritario", opciones = {}) {
    this._limpiar_pulso_sacudida();
    this.secuencia_peticion += 1;
    const seq_stop = this.secuencia_peticion;

    this.ultimo_simbolo_confirmado = "NEUTRAL";
    this.ultimo_codigo_activo = 9;
    this.movimiento_no_stop_activo = false;

    const cmd_stop = this.comando_detener || { id_comando: 9, codigo: 9, nombre: "DETENER" };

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
        detalle: `STOP local aplicado (${motivo}) — Sin envío HTTP`
      });
      this.on_log?.("STOP", `DETENER local: ${motivo}`);
      return;
    }

    await this._enviar_a_api_seguro(cmd_stop, seq_stop, true);
  }

  async _despachar_transicion_confirmada(transicion) {
    const codigo = Number(transicion.codigo);
    const cmd = this.obtener_comando_por_codigo(codigo);

    if (!cmd) {
      this.on_log?.("WARN", `Comando cód ${codigo} no habilitado en el catálogo activo`);
      return;
    }

    if (!this.armado && !this.modo_local) {
      this.on_solicitud_comando?.({
        simbolo: transicion.simbolo,
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "DESARMADO",
        motivo: "Gesto detectado (envío bloqueado en estado DESARMADO)"
      });
      return;
    }

    if (!CODIGOS_PULSO_AUXILIAR.has(codigo)) {
      this.ultimo_simbolo_confirmado = transicion.simbolo;
      this.ultimo_codigo_activo = codigo;
      this.movimiento_no_stop_activo = codigo !== 9;
    }

    if (this.modo_local) {
      this._establecer_estado(ESTADOS_CONTROL.LOCAL, `Simulación local: ${cmd.nombre} (cód ${cmd.codigo})`);
      this.on_solicitud_comando?.({
        simbolo: transicion.simbolo,
        id_comando: cmd.id_comando,
        codigo: cmd.codigo,
        nombre: cmd.nombre,
        modo: "LOCAL",
        motivo: transicion.motivo
      });
      this.on_aceptacion_http?.({
        modo: "LOCAL",
        http_status: null,
        comando: cmd.nombre,
        codigo: cmd.codigo,
        detalle: "Simulado localmente (Activa Enviar a AWS para transmitir)"
      });
      this.on_log?.("LOCAL", `Transición confirmada: ${transicion.simbolo} -> ${cmd.nombre} (cód ${cmd.codigo})`);
      return;
    }

    this.secuencia_peticion += 1;
    const seq_actual = this.secuencia_peticion;

    this.on_solicitud_comando?.({
      simbolo: transicion.simbolo,
      id_comando: cmd.id_comando,
      codigo: cmd.codigo,
      nombre: cmd.nombre,
      modo: "REMOTO",
      motivo: transicion.motivo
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

    this._establecer_estado(ESTADOS_CONTROL.ENVIANDO, `POST /movimientos -> ${cmd.nombre} (cód ${cmd.codigo})`);
    this.on_log?.("REST", `Solicitando POST /movimientos -> id_comando=${cmd.id_comando}, origen="${config.origen_control}"`);

    try {
      const resp = await this.adapter.enviar_comando(
        cmd.id_comando,
        config.id_vehiculo,
        config.origen_control
      );

      if (seq_id !== this.secuencia_peticion && !es_prioritario) {
        this.on_log?.("INFO", `Respuesta HTTP tardía descartada para ${cmd.nombre} (seq #${seq_id})`);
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
        detalle: `Aceptado por API AWS (HTTP ${resp.http_status || 201}) · No implica ejecución física`
      });
      this.on_log?.(
        "HTTP",
        `HTTP ${resp.http_status || 201} Aceptado: ${resp.comando || cmd.nombre} (cód ${resp.codigo ?? cmd.codigo}, id_historial=${resp.id_historial ?? "N/A"})`
      );

      if (this.estado_actual === ESTADOS_CONTROL.ENVIANDO) {
        this._establecer_estado(estado_previo, `Orden aceptada por API: ${resp.comando || cmd.nombre}`);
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
        detalle: `Error HTTP ${error.status || "RED"}: ${error.message}`
      });
      this.on_log?.("ERROR", `Fallo HTTP en POST /movimientos (${cmd.nombre}): ${error.message}`);

      if (error.is_db_error) {
        this.on_rds_confirmado?.(false, true);
      }

      this.armado = false;
      this.habilitacion_mantenida = false;
      this.requiere_neutral = true;
      this.movimiento_no_stop_activo = false;
      this._reiniciar_filtros_temporales();
      this._notificar_habilitacion();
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
    this.inicio_neutral_ms = 0;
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

  _notificar_habilitacion() {
    this.on_estado_habilitacion?.({
      habilitada: this.habilitacion_mantenida,
      requiere_neutral: this.requiere_neutral
    });
  }
}

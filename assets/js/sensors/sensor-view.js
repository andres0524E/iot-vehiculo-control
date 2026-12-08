/**
 * Controlador principal de la pestaña "Sensor" integrado con el resto de la aplicación CONTROL.
 */
import { sensor_config as config } from "./sensor-config.js";
import { SensorManager } from "./sensor-manager.js";
import {
  es_numero_finito,
  capturar_calibracion_neutral,
  recalibrar_rumbo_alpha,
  evaluar_orientacion
} from "./orientation-engine.js";
import { evaluar_sacudida } from "./shake-engine.js";
import { SensorCommandController } from "./sensor-command-controller.js";
import { SensorUiManager } from "./sensor-ui.js";
import { formatear_nombre_comando } from "../format-utils.js";
import { mostrar_notificacion } from "../toast.js";

export class SensorViewController {
  constructor(api_client, main_ui, callbacks = {}) {
    this.api = api_client;
    this.main_ui = main_ui;
    this.on_rds_confirmado = callbacks.on_rds_confirmado || null;
    this.on_movimiento_registrado = callbacks.on_movimiento_registrado || null;
    this.on_animacion_3d = callbacks.on_animacion_3d || null;

    this.sns_ui = new SensorUiManager();
    this.calibracion_actual = null;
    this.muestras_para_autocal = 0;
    this.estado_orientacion_previo = null;
    this.estado_sacudida_previo = null;
    this.ultima_muestra_orientacion = { alpha: 0, beta: 35, gamma: 0, screen_angle: 0, timestamp_ms: 0 };
    this.ultima_evaluacion_ori = null;
    this.ultima_evaluacion_shake = {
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

    this.cmd_controller = new SensorCommandController(this.api, {
      on_estado_sistema: (estado, detalle, flags) => {
        this.sns_ui.actualizar_estado_sistema(estado, detalle, flags);
      },
      on_progreso_estabilidad: (pct, simbolo) => {
        this.sns_ui.actualizar_progreso_estabilidad(pct, simbolo);
      },
      on_solicitud_comando: (info) => {
        this.sns_ui.mostrar_comando_solicitado(info);
      },
      on_aceptacion_http: (info) => {
        this.sns_ui.mostrar_aceptacion_http(info);
        this.on_animacion_3d?.({
          comando: info.comando,
          codigo: info.codigo,
          id_historial: info.id_historial ?? null,
          modo: info.modo,
          origen: info.modo === "REMOTO" ? config.origen_control : "WEB-SENSOR-LOCAL",
          fecha_hora: info.fecha_hora || new Date().toISOString()
        });
        const es_stop_local = info.modo === "LOCAL" && Number(info.codigo) === 9;
        if (info.modo === "REMOTO" || (info.modo === "LOCAL" && !es_stop_local)) {
          this.on_movimiento_registrado?.({
            comando: info.comando,
            codigo: info.codigo,
            id_historial: info.id_historial ?? null,
            modo: info.modo,
            origen: info.modo === "REMOTO" ? config.origen_control : "WEB-SENSOR-LOCAL",
            fecha_hora: info.fecha_hora || new Date().toISOString()
          });
        }
        if (info.modo === "REMOTO" && this.main_ui) {
          const nom_limpio = formatear_nombre_comando(info.comando);
          this.main_ui.mostrar_estado_accion?.("aceptado", `Sensor enviado: ${nom_limpio}`);
          this.main_ui.reflejar_comando_visual?.(
            { codigo: info.codigo, nombre: info.comando },
            { alternar_toggles: !this.main_ui.ws_en_linea }
          );
        }
      },
      on_log: (tipo, msg) => {
        this.sns_ui.registrar_consola(tipo, msg);
      },
      on_rds_confirmado: (ok, es_error_db = false) => {
        this.on_rds_confirmado?.(ok, es_error_db);
      },
      on_estado_habilitacion: (estado_hab) => {
        this.sns_ui.actualizar_estado_habilitacion(estado_hab);
      }
    });

    this.sensor_manager = new SensorManager({
      on_estado_sensores: (estado, texto) => {
        this.sns_ui.actualizar_indicador_sensores(estado, texto, this.sensor_manager.modo_simulacion);
        this.cmd_controller.establecer_sensores_activos(estado === "online");
      },
      on_orientacion: (muestra) => {
        this._procesar_orientacion(muestra);
      },
      on_motion: (muestra_motion) => {
        this._procesar_movimiento(muestra_motion);
      },
      on_log: (tipo, msg) => {
        this.sns_ui.registrar_consola(tipo, msg);
      }
    });
  }

  iniciar() {
    this.sns_ui.renderizar_tabla_leyenda();
    this.cmd_controller.iniciar();
    this._vincular_eventos();
    this.sns_ui.registrar_consola(
      "INFO",
      "Pestaña Sensor iniciada en modo LOCAL y DESARMADO. Activa sensores o usa el simulador."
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
    this.sns_ui.mostrar_evento_wss(payload);
  }

  ejecutar_detener_prioritario(motivo = "Detener prioritario (Sensor)") {
    this.cmd_controller.detener(motivo);
  }

  al_salir_de_vista() {
    if (this.cmd_controller.armado && !this.cmd_controller.modo_local) {
      this.cmd_controller.desarmar_por_fallo("Cambio de pestaña: envío por sensores pausado", true);
    } else if (this.cmd_controller.habilitacion_mantenida) {
      this.cmd_controller.establecer_habilitacion_mantenida(false);
    }
  }

  _procesar_orientacion(muestra) {
    this.ultima_muestra_orientacion = muestra;
    const ahora = muestra.timestamp_ms || performance.now();

    if (
      !this.calibracion_actual?.calibrado &&
      !this.sensor_manager.modo_simulacion &&
      this.sensor_manager.activos &&
      es_numero_finito(muestra?.alpha) &&
      es_numero_finito(muestra?.beta) &&
      es_numero_finito(muestra?.gamma)
    ) {
      this.muestras_para_autocal += 1;
      if (this.muestras_para_autocal >= 6) {
        const cal = capturar_calibracion_neutral({ ...muestra, timestamp_ms: ahora });
        if (cal.calibrado) {
          this.calibracion_actual = cal;
          this.estado_orientacion_previo = null;
          this.sns_ui.actualizar_estado_calibracion(cal);
          this.sns_ui.registrar_consola(
            "SENS",
            "Calibración neutral inicial capturada (sostén el teléfono recto y pulsa Calibrar si cambias de postura)"
          );
        }
      }
    }

    const ev_ori = evaluar_orientacion(
      muestra,
      this.calibracion_actual,
      config.orientacion,
      this.estado_orientacion_previo,
      ahora
    );
    this.estado_orientacion_previo = ev_ori.siguiente_estado;
    this.ultima_evaluacion_ori = ev_ori;

    this.sns_ui.actualizar_lecturas_orientacion(ev_ori, muestra.screen_angle ?? 0);
    this.cmd_controller.actualizar(
      {
        orientacion_eval: ev_ori,
        sacudida_eval: this.ultima_evaluacion_shake
          ? { ...this.ultima_evaluacion_shake, detectado: false }
          : null
      },
      ahora
    );
  }

  _procesar_movimiento(muestra_motion) {
    const ahora = muestra_motion.timestamp_ms || performance.now();
    const ori_para_proyeccion = {
      beta: this.ultima_muestra_orientacion?.beta ?? 0,
      gamma: this.ultima_muestra_orientacion?.gamma ?? 0
    };

    const ev_shake = evaluar_sacudida(
      muestra_motion,
      ori_para_proyeccion,
      config.sacudida,
      this.estado_sacudida_previo,
      ahora
    );
    this.estado_sacudida_previo = ev_shake.siguiente_estado;
    this.ultima_evaluacion_shake = ev_shake;

    this.sns_ui.actualizar_lecturas_aceleracion(ev_shake, muestra_motion);
    this.cmd_controller.actualizar(
      {
        orientacion_eval: this.ultima_evaluacion_ori,
        sacudida_eval: ev_shake
      },
      ahora
    );
  }

  _vincular_eventos() {
    document.getElementById("sns-btn-toggle-sensors")?.addEventListener("click", async () => {
      if (this.sensor_manager.activos) {
        this.sensor_manager.desactivar("Sensores desactivados");
        this.calibracion_actual = null;
        this.muestras_para_autocal = 0;
        this.estado_orientacion_previo = null;
        this.sns_ui.actualizar_estado_calibracion(null);
        this.sns_ui.actualizar_boton_sensores(false);
        await this.cmd_controller.desarmar_por_fallo("Sensores desactivados por el usuario", true);
        return;
      }

      try {
        this.calibracion_actual = null;
        this.muestras_para_autocal = 0;
        this.estado_orientacion_previo = null;
        this.sns_ui.actualizar_estado_calibracion(null);
        await this.sensor_manager.activar();
        this.sns_ui.actualizar_boton_sensores(true);
      } catch (error) {
        this.sns_ui.actualizar_boton_sensores(false);
        this.sns_ui.registrar_consola("ERROR", error.message);
      }
    });

    document.getElementById("sns-btn-calibrate")?.addEventListener("click", () => {
      const muestra_cal = { ...this.ultima_muestra_orientacion, timestamp_ms: performance.now() };
      const cal = capturar_calibracion_neutral(muestra_cal);
      if (!cal.calibrado) {
        this.sns_ui.registrar_consola("WARN", "Sin lectura válida para calibrar. Activa sensores o usa el simulador.");
        return;
      }
      this.calibracion_actual = cal;
      this.estado_orientacion_previo = null;
      this.sns_ui.actualizar_estado_calibracion(cal);
      this.sns_ui.registrar_consola(
        "SENS",
        `Centro neutral calibrado -> Alpha: ${cal.alpha}°, Beta: ${cal.beta}°, Gamma: ${cal.gamma}°`
      );
      this._procesar_orientacion(muestra_cal);
    });

    document.getElementById("sns-switch-local-mode")?.addEventListener("change", (e) => {
      this.sns_ui.mostrar_alerta_seguridad("");
      this.cmd_controller.establecer_modo_local(e.target.checked);
    });

    document.getElementById("sns-switch-arm-send")?.addEventListener("change", (e) => {
      if (e.target.checked && this.sensor_manager.modo_simulacion && !this.sensor_manager.activos) {
        e.target.checked = false;
        const msg =
          "Simulación de escritorio restringida a Modo Local. Usa sensores reales del teléfono para enviar a AWS.";
        this.sns_ui.registrar_consola("WARN", msg);
        this.sns_ui.mostrar_alerta_seguridad(msg, "warning");
        mostrar_notificacion(msg, "warning", 4500);
        return;
      }
      const ok = this.cmd_controller.establecer_armado(e.target.checked);
      if (!ok) {
        e.target.checked = false;
        const motivo = this.cmd_controller.ultimo_error_armado || "No se pudo habilitar el envío a AWS.";
        this.sns_ui.mostrar_alerta_seguridad(motivo, "warning");
        mostrar_notificacion(motivo, "warning", 4800);
        return;
      }
      this.sns_ui.mostrar_alerta_seguridad("");
      if (e.target.checked) {
        mostrar_notificacion("Envío a AWS ARMADO: mantén presionado el botón para mover.", "success", 3200);
      }
    });

    document.getElementById("sns-btn-emergency-stop")?.addEventListener("click", () => {
      this.ejecutar_detener_prioritario("Botón prioritario DETENER en pestaña Sensor");
    });

    document.getElementById("sns-btn-clear-console")?.addEventListener("click", () => {
      this.sns_ui.limpiar_consola();
    });

    const btn_hold = document.getElementById("sns-btn-hold-enable");
    if (btn_hold) {
      const activar_hold = (e) => {
        e.preventDefault();
        try {
          btn_hold.setPointerCapture?.(e.pointerId);
        } catch (_err) {}
        this.cmd_controller.establecer_habilitacion_mantenida(true);
        if (this.calibracion_actual?.calibrado && !this.sensor_manager.modo_simulacion) {
          this.calibracion_actual = recalibrar_rumbo_alpha(this.calibracion_actual, this.ultima_muestra_orientacion);
          if (this.estado_orientacion_previo?.filtrado) {
            this.estado_orientacion_previo.filtrado.delta_alpha = 0;
          }
          if (es_numero_finito(this.ultima_muestra_orientacion?.alpha)) {
            this._procesar_orientacion({ ...this.ultima_muestra_orientacion, timestamp_ms: performance.now() });
          }
        }
      };
      const soltar_hold = (e) => {
        e?.preventDefault?.();
        if (!document.getElementById("sns-sim-hold-lock")?.checked) {
          this.cmd_controller.establecer_habilitacion_mantenida(false);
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
          this.cmd_controller.establecer_habilitacion_mantenida(true);
        }
      });
      btn_hold.addEventListener("keyup", (e) => {
        if (e.code === "Enter") {
          this.cmd_controller.establecer_habilitacion_mantenida(false);
        }
      });
    }

    document.querySelectorAll("#panel-sensor [data-sns-tactile-code]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cod = Number(btn.dataset.snsTactileCode);
        this.cmd_controller.ejecutar_comando_tactil(cod, `Botón táctil (${btn.textContent.trim()})`);
      });
    });

    const emitir_desde_sliders = () => {
      if (!this.cmd_controller.modo_local) {
        this.cmd_controller.establecer_modo_local(true);
      }
      const alpha = Number(document.getElementById("sns-sim-alpha")?.value || 0);
      const beta = Number(document.getElementById("sns-sim-beta")?.value || 35);
      const gamma = Number(document.getElementById("sns-sim-gamma")?.value || 0);
      const val_a = document.getElementById("sns-sim-alpha-val");
      const val_b = document.getElementById("sns-sim-beta-val");
      const val_g = document.getElementById("sns-sim-gamma-val");
      if (val_a) val_a.textContent = `${alpha}°`;
      if (val_b) val_b.textContent = `${beta}°`;
      if (val_g) val_g.textContent = `${gamma}°`;

      if (!this.calibracion_actual?.calibrado) {
        this.calibracion_actual = capturar_calibracion_neutral({ alpha: 0, beta: 35, gamma: 0, screen_angle: 0 });
        this.sns_ui.actualizar_estado_calibracion(this.calibracion_actual);
      }
      this.sensor_manager.inyectar_orientacion_simulada({ alpha, beta, gamma, screen_angle: 0 });
    };

    ["sns-sim-alpha", "sns-sim-beta", "sns-sim-gamma"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", emitir_desde_sliders);
    });

    document.getElementById("sns-sim-hold-lock")?.addEventListener("change", (e) => {
      this.cmd_controller.establecer_habilitacion_mantenida(e.target.checked);
    });

    document.querySelectorAll("#panel-sensor [data-sns-sim-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!this.cmd_controller.modo_local) this.cmd_controller.establecer_modo_local(true);
        const preset = btn.dataset.snsSimPreset;
        const hold_chk = document.getElementById("sns-sim-hold-lock");
        if (hold_chk && !hold_chk.checked) {
          hold_chk.checked = true;
          this.cmd_controller.establecer_habilitacion_mantenida(true);
        }

        if (!this.calibracion_actual?.calibrado) {
          this.calibracion_actual = capturar_calibracion_neutral({ alpha: 0, beta: 35, gamma: 0, screen_angle: 0 });
          this.sns_ui.actualizar_estado_calibracion(this.calibracion_actual);
        }

        const set_sliders = (a, b, g) => {
          const el_a = document.getElementById("sns-sim-alpha");
          const el_b = document.getElementById("sns-sim-beta");
          const el_g = document.getElementById("sns-sim-gamma");
          if (el_a) el_a.value = String(a);
          if (el_b) el_b.value = String(b);
          if (el_g) el_g.value = String(g);
          const lbl_a = document.getElementById("sns-sim-alpha-val");
          const lbl_b = document.getElementById("sns-sim-beta-val");
          const lbl_g = document.getElementById("sns-sim-gamma-val");
          if (lbl_a) lbl_a.textContent = `${a}°`;
          if (lbl_b) lbl_b.textContent = `${b}°`;
          if (lbl_g) lbl_g.textContent = `${g}°`;
        };

        const delay_ms = config.control_seguro.confirmacion_estable_ms + 30;
        switch (preset) {
          case "NEUTRAL":
            set_sliders(0, 35, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 0 });
            break;
          case "AVANZAR":
            set_sliders(0, 12, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 12, gamma: 0 });
            setTimeout(() => this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 12, gamma: 0 }), delay_ms);
            break;
          case "RETROCEDER":
            set_sliders(0, 58, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 58, gamma: 0 });
            setTimeout(() => this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 58, gamma: 0 }), delay_ms);
            break;
          case "GIRO_IZQ":
            set_sliders(0, 35, -24);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: -24 });
            setTimeout(() => this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: -24 }), delay_ms);
            break;
          case "GIRO_DER":
            set_sliders(0, 35, 24);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 24 });
            setTimeout(() => this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 24 }), delay_ms);
            break;
          case "CABINA_IZQ":
            set_sliders(32, 35, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 32, beta: 35, gamma: 0 });
            setTimeout(() => this.sensor_manager.inyectar_orientacion_simulada({ alpha: 32, beta: 35, gamma: 0 }), delay_ms);
            break;
          case "CABINA_DER":
            set_sliders(328, 35, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 328, beta: 35, gamma: 0 });
            setTimeout(() => this.sensor_manager.inyectar_orientacion_simulada({ alpha: 328, beta: 35, gamma: 0 }), delay_ms);
            break;
          case "SACUDIDA_ARRIBA":
            set_sliders(0, 35, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 0 });
            this.sensor_manager.inyectar_sacudida_simulada("ARRIBA", { alpha: 0, beta: 35, gamma: 0 });
            break;
          case "SACUDIDA_ABAJO":
            set_sliders(0, 35, 0);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 0, beta: 35, gamma: 0 });
            this.sensor_manager.inyectar_sacudida_simulada("ABAJO", { alpha: 0, beta: 35, gamma: 0 });
            break;
          case "CONFLICTO":
            set_sliders(35, 10, 26);
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: 35, beta: 10, gamma: 26 });
            break;
          case "NULL":
            this.sensor_manager.inyectar_orientacion_simulada({ alpha: null, beta: null, gamma: null });
            break;
          default:
            break;
        }
      });
    });

    document.getElementById("sns-cfg-zm-orugas")?.addEventListener("change", (e) => {
      const v = Math.max(4, Math.min(25, Number(e.target.value) || 10));
      e.target.value = String(v);
      config.orientacion.zona_muerta_orugas_deg = v;
      config.orientacion.umbral_activar_orugas_deg = v + 6;
    });
    document.getElementById("sns-cfg-zm-cabina")?.addEventListener("change", (e) => {
      const v = Math.max(6, Math.min(35, Number(e.target.value) || 15));
      e.target.value = String(v);
      config.orientacion.zona_muerta_cabina_deg = v;
      config.orientacion.umbral_activar_cabina_deg = v + 3;
    });
    document.getElementById("sns-cfg-confirm-ms")?.addEventListener("change", (e) => {
      const v = Math.max(100, Math.min(1000, Number(e.target.value) || 250));
      e.target.value = String(v);
      this.cmd_controller.confirmacion_estable_ms = v;
    });
    document.getElementById("sns-cfg-shake-ms2")?.addEventListener("change", (e) => {
      const v = Math.max(1.5, Math.min(15, Number(e.target.value) || 3.4));
      e.target.value = String(v);
      config.sacudida.umbral_ms2 = v;
    });
    document.getElementById("sns-cfg-pulse-ms")?.addEventListener("change", (e) => {
      const v = Math.max(400, Math.min(4000, Number(e.target.value) || 2000));
      e.target.value = String(v);
      config.sacudida.pulso_simulado_ms = v;
      this.cmd_controller.pulso_simulado_ms = v;
    });
    document.getElementById("sns-cfg-inv-pitch")?.addEventListener("change", (e) => {
      config.orientacion.invertir_inclinacion = e.target.checked;
    });
    document.getElementById("sns-cfg-inv-yaw")?.addEventListener("change", (e) => {
      config.orientacion.invertir_cabina = e.target.checked;
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) return;
      if (this.cmd_controller.armado && !this.cmd_controller.modo_local) {
        this.cmd_controller.desarmar_por_fallo("Pantalla oculta (visibilitychange)", true);
      } else if (this.cmd_controller.habilitacion_mantenida) {
        this.cmd_controller.establecer_habilitacion_mantenida(false);
      }
    });

    window.addEventListener("pagehide", () => {
      if (this.cmd_controller.armado && !this.cmd_controller.modo_local) {
        this.cmd_controller.desarmar_por_fallo("Página cerrada o en segundo plano (pagehide)", true);
      } else if (this.cmd_controller.habilitacion_mantenida) {
        this.cmd_controller.establecer_habilitacion_mantenida(false);
      }
    });
  }
}

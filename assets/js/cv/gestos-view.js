/**
 * Controlador principal de la pestaña "Gestos" integrado con el resto de la aplicación CONTROL.
 */
import { cv_config } from "./cv-config.js";
import { CameraManager } from "./camera.js";
import { HandTracker } from "./hand-tracker.js";
import {
  calibrar_manos_neutrales,
  evaluar_fotograma_bimanual,
  generar_landmarks_sinteticos,
  ejecutar_pruebas_unitarias_geometria
} from "./gesture-engine.js";
import { CvCommandController } from "./cv-command-controller.js";
import { CvUiManager } from "./cv-ui.js";
import { formatear_nombre_comando } from "../format-utils.js";

export class GestosViewController {
  constructor(api_client, main_ui, callbacks = {}) {
    this.api = api_client;
    this.main_ui = main_ui;
    this.on_rds_confirmado = callbacks.on_rds_confirmado || null;
    this.on_movimiento_registrado = callbacks.on_movimiento_registrado || null;
    this.on_animacion_3d = callbacks.on_animacion_3d || null;

    this.cv_ui = new CvUiManager();
    this.calibracion_actual = null;
    this.ultimas_manos_detectadas = [];
    this.gestos_previos_por_mano = { Left: null, Right: null };
    this.timer_simulacion_sintetica = null;

    this.cmd_controller = new CvCommandController(this.api, {
      on_estado_sistema: (estado, detalle, flags) => {
        this.cv_ui.actualizar_estado_sistema(estado, detalle, flags);
      },
      on_progreso_estabilidad: (pct, simbolo) => {
        this.cv_ui.actualizar_progreso_estabilidad(pct, simbolo);
      },
      on_solicitud_comando: (info) => {
        this.cv_ui.mostrar_comando_solicitado(info);
      },
      on_aceptacion_http: (info) => {
        this.cv_ui.mostrar_aceptacion_http(info);
        this.on_animacion_3d?.({
          comando: info.comando,
          codigo: info.codigo,
          id_historial: info.id_historial ?? null,
          modo: info.modo,
          origen: info.modo === "REMOTO" ? cv_config.origen_control : "WEB-CV-LOCAL",
          fecha_hora: info.fecha_hora || new Date().toISOString()
        });
        const es_stop_local = info.modo === "LOCAL" && Number(info.codigo) === 9;
        if (info.modo === "REMOTO" || (info.modo === "LOCAL" && !es_stop_local)) {
          this.on_movimiento_registrado?.({
            comando: info.comando,
            codigo: info.codigo,
            id_historial: info.id_historial ?? null,
            modo: info.modo,
            origen: info.modo === "REMOTO" ? cv_config.origen_control : "WEB-CV-LOCAL",
            fecha_hora: info.fecha_hora || new Date().toISOString()
          });
        }
        if (info.modo === "REMOTO" && this.main_ui) {
          const nom_limpio = formatear_nombre_comando(info.comando);
          this.main_ui.mostrar_estado_accion?.("aceptado", `Gesto enviado: ${nom_limpio}`);
          this.main_ui.reflejar_comando_visual?.(
            { codigo: info.codigo, nombre: info.comando },
            { alternar_toggles: !this.main_ui.ws_en_linea }
          );
        }
      },
      on_log: (tipo, msg) => {
        this.cv_ui.registrar_consola(tipo, msg);
      },
      on_rds_confirmado: (ok, es_error_db = false) => {
        this.on_rds_confirmado?.(ok, es_error_db);
      }
    });

    this.video_el = document.getElementById("cv-video");
    this.canvas_el = document.getElementById("cv-canvas");

    this.camera = new CameraManager(this.video_el, this.canvas_el, (estado, _texto) => {
      this.cv_ui.actualizar_indicador_camara(estado);
      const overlay = document.getElementById("camera-placeholder");
      if (overlay) {
        overlay.classList.toggle("d-none", estado === "active");
      }
    });

    this.tracker = new HandTracker(this.camera, {
      on_modelo_estado: (estado, texto) => {
        this.cv_ui.actualizar_estado_modelo(estado, texto);
        this.cv_ui.registrar_consola(estado === "error" ? "ERROR" : "CV", texto);
      },
      on_resultados: (manos_normalizadas, fps) => {
        this.cv_ui.actualizar_fps(fps);
        this._procesar_manos_en_pipeline(manos_normalizadas);
      }
    });
  }

  iniciar() {
    this.cv_ui.renderizar_tabla_leyenda_gestos();
    this.cmd_controller.iniciar();
    this._vincular_eventos();
    this.cv_ui.registrar_consola("INFO", "Módulo de control por gestos listo en modo prueba local.");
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
    this.cv_ui.mostrar_evento_wss(payload);
  }

  ejecutar_detener_prioritario(motivo = "Detener prioritario") {
    this.cmd_controller.ejecutar_detener_prioritario(motivo);
  }

  al_salir_de_vista() {
    // Si el usuario cambia a otra pestaña y tenía envío remoto armado, desarmar por seguridad
    if (this.cmd_controller.armado && !this.cmd_controller.modo_local) {
      this.cmd_controller.desarmar_por_fallo("Cambio de pestaña: envío por gestos pausado", true);
    }
  }

  _procesar_manos_en_pipeline(manos_normalizadas) {
    this.ultimas_manos_detectadas = Array.isArray(manos_normalizadas) ? manos_normalizadas : [];

    const evaluacion = evaluar_fotograma_bimanual(this.ultimas_manos_detectadas, {
      geometria: cv_config.geometria,
      calibracion: this.calibracion_actual,
      mapa_gestos: cv_config.mapa_gestos,
      gestos_previos_por_mano: this.gestos_previos_por_mano
    });

    this.gestos_previos_por_mano.Left = evaluacion.manos?.Left?.simbolo || null;
    this.gestos_previos_por_mano.Right = evaluacion.manos?.Right?.simbolo || null;

    this.cv_ui.actualizar_telemetria_manos(evaluacion);
    this.cmd_controller.actualizar(evaluacion, performance.now());
  }

  async alternar_camara() {
    this._detener_simulacion_sintetica();

    if (this.camera.activa) {
      this.tracker.detener_bucle();
      this.camera.detener(true);
      this.ultimas_manos_detectadas = [];
      await this.cmd_controller.desarmar_por_fallo("Cámara cerrada por el usuario", true);
      return;
    }

    try {
      await this.tracker.inicializar_modelo();
      await this.camera.iniciar();
      this.camera.establecer_espejo(document.getElementById("switch-mirror-video")?.checked ?? true);
      this.tracker.iniciar_bucle();
      this.cv_ui.registrar_consola("CV", "Captura de cámara iniciada.");
    } catch (error) {
      this.cv_ui.registrar_consola("ERROR", error.message);
    }
  }

  ejecutar_calibracion() {
    if (!this.ultimas_manos_detectadas || this.ultimas_manos_detectadas.length === 0) {
      this.cv_ui.registrar_consola(
        "WARN",
        "Coloca al menos una mano frente a la cámara para calibrar tu centro."
      );
      return;
    }
    this.calibracion_actual = calibrar_manos_neutrales(this.ultimas_manos_detectadas);
    const izq_ang = this.calibracion_actual.Left?.angulo_centro_deg ?? 0;
    const der_ang = this.calibracion_actual.Right?.angulo_centro_deg ?? 0;
    const badge_cal = document.getElementById("calibration-status-badge");
    if (badge_cal) {
      badge_cal.className = "badge bg-success";
      badge_cal.textContent = "Calibrado";
    }
    this.cv_ui.registrar_consola(
      "CV",
      `Centro calibrado -> Izq: ${izq_ang}°, Der: ${der_ang}°`
    );
  }

  _detener_simulacion_sintetica() {
    if (this.timer_simulacion_sintetica) {
      clearInterval(this.timer_simulacion_sintetica);
      this.timer_simulacion_sintetica = null;
    }
  }

  simular_escenario_sintetico(escenario) {
    this._detener_simulacion_sintetica();
    if (this.camera.activa) {
      this.tracker.detener_bucle();
      this.camera.detener(true);
    }

    const overlay = document.getElementById("camera-placeholder");
    if (overlay) overlay.classList.add("d-none");

    if (this.canvas_el) {
      this.canvas_el.width = 640;
      this.canvas_el.height = 360;
    }

    let manos = [];
    switch (escenario) {
      case "AMBAS_MANOS_21_PTS":
        manos = [
          { rol_mano: "Left", etiqueta_mano: "Mano Izquierda", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.28, 0.78) },
          { rol_mano: "Right", etiqueta_mano: "Mano Derecha", landmarks: generar_landmarks_sinteticos("CINCO_DEDOS", 0.72, 0.78) }
        ];
        break;
      case "IZQ_AVANZAR":
        manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.35, 0.78) }];
        break;
      case "IZQ_RETROCEDER":
        manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("REVERSA_L", 0.35, 0.78) }];
        break;
      case "IZQ_GIRAR_IZQ":
        manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("INCLINADA_IZQ", 0.35, 0.78) }];
        break;
      case "IZQ_GIRAR_DER":
        manos = [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("INCLINADA_DER", 0.35, 0.78) }];
        break;
      case "DER_SUBIR_BRAZO":
        manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE", 0.65, 0.78) }];
        break;
      case "DER_BAJAR_BRAZO":
        manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("DOS_DEDOS", 0.65, 0.78) }];
        break;
      case "DER_PALANCA_IZQ":
        manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("TRES_DEDOS", 0.65, 0.78) }];
        break;
      case "DER_PALANCA_DER":
        manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("CUATRO_DEDOS", 0.65, 0.78) }];
        break;
      case "DER_LED":
        manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PELLIZCO_LED", 0.65, 0.78) }];
        break;
      case "DER_SONIDO":
        manos = [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("CINCO_DEDOS", 0.65, 0.78) }];
        break;
      case "AMBOS_PUNOS":
        manos = [
          { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PUNO", 0.3, 0.75) },
          { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PUNO", 0.7, 0.75) }
        ];
        break;
      case "CONFLICTO_BIMANUAL":
        manos = [
          { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.3, 0.78) },
          { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE", 0.7, 0.78) }
        ];
        break;
      case "PERDIDA_MANOS":
        manos = [];
        break;
      default:
        break;
    }

    this.cv_ui.registrar_consola("SIM", `Probando gesto sintético: ${escenario}`);
    this.tracker.dibujar_manos(manos);
    this._procesar_manos_en_pipeline(manos);

    let ticks = 0;
    this.timer_simulacion_sintetica = setInterval(() => {
      ticks += 1;
      this.tracker.dibujar_manos(manos);
      this._procesar_manos_en_pipeline(manos);
      if (ticks >= 9) {
        this._detener_simulacion_sintetica();
      }
    }, 50);
  }

  _vincular_eventos() {
    document.getElementById("btn-toggle-camera")?.addEventListener("click", () => {
      this.alternar_camara();
    });

    document.getElementById("btn-calibrate")?.addEventListener("click", () => {
      this.ejecutar_calibracion();
    });

    document.getElementById("switch-mirror-video")?.addEventListener("change", (e) => {
      this.camera.establecer_espejo(e.target.checked);
      this.cv_ui.registrar_consola("CV", `Modo espejo ${e.target.checked ? "activado" : "desactivado"}`);
    });

    document.getElementById("switch-local-mode")?.addEventListener("change", (e) => {
      this.cmd_controller.establecer_modo_local(e.target.checked);
    });

    document.getElementById("switch-arm-send")?.addEventListener("change", (e) => {
      const ok = this.cmd_controller.establecer_armado(e.target.checked);
      if (!ok) {
        e.target.checked = false;
      }
    });

    document.getElementById("cv-btn-emergency-stop")?.addEventListener("click", () => {
      this.ejecutar_detener_prioritario("Botón Detener en pestaña Gestos");
    });

    document.getElementById("btn-clear-console")?.addEventListener("click", () => {
      this.cv_ui.limpiar_consola();
    });

    document.getElementById("input-confirm-ms")?.addEventListener("change", (e) => {
      const val = Math.max(100, Math.min(1500, Number(e.target.value) || 250));
      e.target.value = String(val);
      this.cmd_controller.confirmacion_estable_ms = val;
      this.cv_ui.registrar_consola("CFG", `Confirmación ajustada a ${val} ms`);
    });

    document.getElementById("input-loss-ms")?.addEventListener("change", (e) => {
      const val = Math.max(80, Math.min(1500, Number(e.target.value) || 200));
      e.target.value = String(val);
      this.cmd_controller.perdida_o_ambiguedad_ms = val;
      this.cv_ui.registrar_consola("CFG", `Pausa automática ajustada a ${val} ms`);
    });

    document.querySelectorAll("#panel-gestos [data-sim-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.simular_escenario_sintetico(btn.dataset.simScenario);
      });
    });

    document.getElementById("btn-run-unit-tests")?.addEventListener("click", () => {
      const res = ejecutar_pruebas_unitarias_geometria();
      const badge_test = document.getElementById("unit-test-result-badge");
      if (badge_test) {
        badge_test.className = res.fallidas === 0 ? "badge bg-success" : "badge bg-danger";
        badge_test.textContent = `${res.aprobadas}/${res.total} OK`;
      }
      this.cv_ui.registrar_consola(
        res.fallidas === 0 ? "PASS" : "ERROR",
        `Verificación interna: ${res.aprobadas}/${res.total} pruebas aprobadas.`
      );
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.cmd_controller.armado && !this.cmd_controller.modo_local) {
        this.cmd_controller.desarmar_por_fallo("Pestaña del navegador en segundo plano", true);
      }
    });
  }
}

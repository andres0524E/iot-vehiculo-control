/**
 * Gestor de Sensores Inerciales y Simulador de Escritorio (Puntos 3.4, 4.1–4.5, 10.5).
 *
 * Responsabilidad única:
 * - Verificar contexto seguro HTTPS y disponibilidad de DeviceOrientationEvent / DeviceMotionEvent.
 * - Solicitar permisos explícitos mediante requestPermission() cuando existan (iOS 13+).
 * - Suscribir y retirar listeners (`deviceorientation`, `devicemotion`, `orientationchange`)
 *   con marcas de tiempo monotónicas (performance.now()) y detección de datos nulos o sin lecturas.
 * - Proveer inyección sintética en escritorio claramente marcada como simulación local.
 */
import { es_numero_finito } from "./orientation-engine.js";

function obtener_angulo_pantalla() {
  if (typeof window === "undefined") return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === "number") {
    return window.screen.orientation.angle;
  }
  if (typeof window.orientation === "number") {
    return window.orientation;
  }
  return 0;
}

export class SensorManager {
  constructor(callbacks = {}) {
    this.on_estado_sensores = callbacks.on_estado_sensores || null;
    this.on_orientacion = callbacks.on_orientacion || null;
    this.on_motion = callbacks.on_motion || null;
    this.on_log = callbacks.on_log || null;

    this.activos = false;
    this.modo_simulacion = false;
    this.estado_actual_sensores = "neutral";
    this.ultima_muestra_ori_ms = 0;
    this.ultima_muestra_mot_ms = 0;
    this.muestras_ori_nulas = 0;
    this.muestras_ori_validas = 0;
    this.watchdog_timer = null;
    this.sim_timers = [];

    this._handler_ori = (e) => this._procesar_device_orientation(e);
    this._handler_mot = (e) => this._procesar_device_motion(e);
    this._handler_screen = () => this._emitir_cambio_pantalla();
  }

  _emitir_estado_sensores(estado, texto) {
    this.estado_actual_sensores = estado;
    this.on_estado_sensores?.(estado, texto);
  }

  diagnosticar_entorno() {
    const es_localhost =
      typeof window !== "undefined" &&
      ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    const contexto_seguro = typeof window !== "undefined" ? Boolean(window.isSecureContext || es_localhost) : false;
    const soporta_ori = typeof window !== "undefined" && "DeviceOrientationEvent" in window;
    const soporta_mot = typeof window !== "undefined" && "DeviceMotionEvent" in window;
    const requiere_permiso_ios =
      (soporta_ori && typeof window.DeviceOrientationEvent.requestPermission === "function") ||
      (soporta_mot && typeof window.DeviceMotionEvent.requestPermission === "function");

    return {
      contexto_seguro,
      soporta_ori,
      soporta_mot,
      requiere_permiso_ios,
      screen_angle: obtener_angulo_pantalla()
    };
  }

  async activar() {
    if (this.activos) return true;
    this.detener_simulacion();

    const diag = this.diagnosticar_entorno();
    if (!diag.contexto_seguro) {
      const msg = "Los sensores requieren HTTPS (por ejemplo GitHub Pages o localhost).";
      this._emitir_estado_sensores("offline", "Requiere HTTPS");
      this.on_log?.("ERROR", msg);
      throw new Error(msg);
    }

    if (!diag.soporta_ori && !diag.soporta_mot) {
      const msg = "Este navegador no expone APIs de giroscopio/acelerómetro. Usa el simulador local en escritorio.";
      this._emitir_estado_sensores("offline", "Sin API de sensores");
      this.on_log?.("WARN", msg);
      throw new Error(msg);
    }

    this._emitir_estado_sensores("connecting", "Solicitando permisos...");

    try {
      const promesas_permisos = [];
      if (
        typeof window.DeviceOrientationEvent !== "undefined" &&
        typeof window.DeviceOrientationEvent.requestPermission === "function"
      ) {
        promesas_permisos.push({
          tipo: "orientacion",
          promesa: window.DeviceOrientationEvent.requestPermission()
        });
      }

      if (
        typeof window.DeviceMotionEvent !== "undefined" &&
        typeof window.DeviceMotionEvent.requestPermission === "function"
      ) {
        promesas_permisos.push({
          tipo: "movimiento",
          promesa: window.DeviceMotionEvent.requestPermission()
        });
      }

      if (promesas_permisos.length > 0) {
        const resultados = await Promise.all(
          promesas_permisos.map(async (item) => ({
            tipo: item.tipo,
            estado: await item.promesa
          }))
        );
        for (const r of resultados) {
          if (r.estado !== "granted") {
            throw new Error(
              r.tipo === "orientacion"
                ? "Permiso de orientación (giroscopio) denegado por el usuario."
                : "Permiso de movimiento (acelerómetro) denegado por el usuario."
            );
          }
        }
      }
    } catch (error) {
      const msg = error?.message || "Permiso de sensores denegado.";
      this._emitir_estado_sensores("offline", "Permiso denegado");
      this.on_log?.("ERROR", msg);
      throw new Error(msg);
    }

    this.modo_simulacion = false;
    this.activos = true;
    this.muestras_ori_nulas = 0;
    this.muestras_ori_validas = 0;
    this.ultima_muestra_ori_ms = performance.now();
    this.ultima_muestra_mot_ms = performance.now();

    window.addEventListener("deviceorientation", this._handler_ori);
    window.addEventListener("devicemotion", this._handler_mot);
    window.addEventListener("orientationchange", this._handler_screen);

    this.watchdog_timer = setInterval(() => this._verificar_lecturas_vivas(), 600);
    this._emitir_estado_sensores("connecting", "Esperando lecturas...");
    this.on_log?.("SENS", "Listeners de sensores activados. Mueve el teléfono para verificar lecturas.");
    return true;
  }

  desactivar(motivo = "Sensores desactivados") {
    if (typeof window !== "undefined") {
      window.removeEventListener("deviceorientation", this._handler_ori);
      window.removeEventListener("devicemotion", this._handler_mot);
      window.removeEventListener("orientationchange", this._handler_screen);
    }
    if (this.watchdog_timer) {
      clearInterval(this.watchdog_timer);
      this.watchdog_timer = null;
    }
    this.detener_simulacion();
    this.activos = false;
    this._emitir_estado_sensores("neutral", motivo);
  }

  _emitir_cambio_pantalla() {
    this.on_log?.("SENS", `Rotación de pantalla detectada (${obtener_angulo_pantalla()}°)`);
  }

  _verificar_lecturas_vivas() {
    if (!this.activos || this.modo_simulacion) return;
    const ahora = performance.now();
    if (this.muestras_ori_validas === 0 && ahora - this.ultima_muestra_ori_ms > 2200) {
      this._emitir_estado_sensores("offline", "Sin sensor físico (solo escritorio)");
      this.on_log?.(
        "WARN",
        "El navegador no emite lecturas reales (posible PC sin giroscopio). Usa el simulador local en opciones de laboratorio."
      );
      clearInterval(this.watchdog_timer);
      this.watchdog_timer = null;
    } else if (this.muestras_ori_validas > 0 && ahora - this.ultima_muestra_ori_ms > 3000) {
      if (this.estado_actual_sensores !== "offline") {
        this._emitir_estado_sensores("offline", "Lectura interrumpida");
      }
      this.on_orientacion?.({
        alpha: null,
        beta: null,
        gamma: null,
        screen_angle: obtener_angulo_pantalla(),
        timestamp_ms: ahora,
        simulado: false
      });
    }
  }

  _procesar_device_orientation(event) {
    if (!this.activos) return;
    const ts = performance.now();
    this.ultima_muestra_ori_ms = ts;

    const valido =
      es_numero_finito(event.alpha) &&
      es_numero_finito(event.beta) &&
      es_numero_finito(event.gamma);

    if (!valido) {
      this.muestras_ori_nulas += 1;
      if (this.muestras_ori_nulas >= 5 && this.muestras_ori_validas === 0) {
        this._emitir_estado_sensores("offline", "Sensor reporta valores null");
      }
      this.on_orientacion?.({
        alpha: null,
        beta: null,
        gamma: null,
        screen_angle: obtener_angulo_pantalla(),
        timestamp_ms: ts,
        simulado: false
      });
      return;
    }

    this.muestras_ori_validas += 1;
    if (this.estado_actual_sensores !== "online") {
      const es_primera = this.muestras_ori_validas === 1;
      this._emitir_estado_sensores("online", "Sensores reales activos");
      this.on_log?.(
        "SENS",
        es_primera
          ? "Lecturas reales de giroscopio y orientación confirmadas."
          : "Lecturas reales de sensores recuperadas."
      );
    }

    this.on_orientacion?.({
      alpha: Number(event.alpha),
      beta: Number(event.beta),
      gamma: Number(event.gamma),
      absolute: Boolean(event.absolute),
      screen_angle: obtener_angulo_pantalla(),
      timestamp_ms: ts,
      simulado: false
    });
  }

  _procesar_device_motion(event) {
    if (!this.activos) return;
    const ts = performance.now();
    this.ultima_muestra_mot_ms = ts;

    const acc = event.acceleration
      ? {
          x: event.acceleration.x,
          y: event.acceleration.y,
          z: event.acceleration.z
        }
      : null;

    const acc_g = event.accelerationIncludingGravity
      ? {
          x: event.accelerationIncludingGravity.x,
          y: event.accelerationIncludingGravity.y,
          z: event.accelerationIncludingGravity.z
        }
      : null;

    const rot = event.rotationRate
      ? {
          alpha: event.rotationRate.alpha,
          beta: event.rotationRate.beta,
          gamma: event.rotationRate.gamma
        }
      : null;

    this.on_motion?.({
      acceleration: acc,
      accelerationIncludingGravity: acc_g,
      rotationRate: rot,
      interval: event.interval ?? null,
      timestamp_ms: ts,
      simulado: false
    });
  }

  // ==========================================================================
  // Simulador Local de Escritorio (claramente identificado como simulación)
  // ==========================================================================
  inyectar_orientacion_simulada({ alpha = 0, beta = 35, gamma = 0, screen_angle = 0 } = {}) {
    if (this.activos && !this.modo_simulacion) {
      this.desactivar("Cambiado a simulación local");
    }
    this.modo_simulacion = true;
    const ts = performance.now();
    this._emitir_estado_sensores("warning", "Simulación local (escritorio)");

    const muestra_ori = {
      alpha: es_numero_finito(alpha) ? Number(alpha) : null,
      beta: es_numero_finito(beta) ? Number(beta) : null,
      gamma: es_numero_finito(gamma) ? Number(gamma) : null,
      screen_angle: Number(screen_angle) || 0,
      timestamp_ms: ts,
      simulado: true
    };
    this.on_orientacion?.(muestra_ori);

    // Emitimos reposo lineal en motion para mantener alineado el acelerómetro simulado
    this.on_motion?.({
      acceleration: { x: 0, y: 0, z: 0 },
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      timestamp_ms: ts,
      simulado: true
    });
  }

  inyectar_sacudida_simulada(direccion = "ARRIBA", orientacion_actual = { alpha: 0, beta: 0, gamma: 0 }) {
    this.detener_simulacion();
    this.modo_simulacion = true;
    this._emitir_estado_sensores("warning", "Simulación local (escritorio)");

    const signo = direccion === "ABAJO" ? -1 : 1;
    const ori = {
      alpha: Number(orientacion_actual?.alpha) || 0,
      beta: Number(orientacion_actual?.beta) || 0,
      gamma: Number(orientacion_actual?.gamma) || 0,
      screen_angle: 0,
      simulado: true
    };

    const emitir_aceleracion = (a_vert_mundo, ts_ms) => {
      const b = (ori.beta * Math.PI) / 180;
      const g = (ori.gamma * Math.PI) / 180;
      const ux = -Math.sin(g) * Math.cos(b);
      const uy = Math.sin(b);
      const uz = Math.cos(g) * Math.cos(b);
      this.on_orientacion?.({ ...ori, timestamp_ms: ts_ms });
      this.on_motion?.({
        acceleration: {
          x: Number((a_vert_mundo * ux).toFixed(3)),
          y: Number((a_vert_mundo * uy).toFixed(3)),
          z: Number((a_vert_mundo * uz).toFixed(3))
        },
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        timestamp_ms: ts_ms,
        simulado: true
      });
    };

    // Secuencia física realista de dos fases: impulso fuerte (+8.5 o -8.5) y frenado contrario a 160 ms
    const t0 = performance.now();
    emitir_aceleracion(signo * 8.5, t0);

    this.sim_timers.push(
      setTimeout(() => emitir_aceleracion(-signo * 5.2, t0 + 160), 160),
      setTimeout(() => emitir_aceleracion(0, t0 + 260), 260)
    );
  }

  detener_simulacion() {
    while (this.sim_timers.length > 0) {
      clearTimeout(this.sim_timers.pop());
    }
  }
}

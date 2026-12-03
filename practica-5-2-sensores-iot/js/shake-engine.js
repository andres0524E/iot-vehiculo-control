/**
 * Motor Puro de Detección de Sacudida Vertical con Estimación de Gravedad (5.2 Electrónica Sensorial para IoT).
 *
 * Responsabilidad única (Puntos 4.4, 5.3, 5.4, 9.1 y 11.1):
 * - Cero dependencias del DOM, Canvas, Fetch o WebSocket.
 * - Transforma la aceleración lineal al eje vertical del mundo usando la orientación (beta, gamma).
 * - Si `acceleration` es null o incompleta, utiliza `accelerationIncludingGravity` con filtro
 *   pasa-bajas validado antes de habilitar sacudidas; si no es fiable, deshabilita esa función.
 * - Detecta la primera fase del gesto (>= umbral_ms2) seguida de su frenado contrario dentro de
 *   la ventana temporal [100 ms, 300 ms], y aplica bloqueo (800 ms) para jamás interpretar el frenado
 *   como una segunda orden contraria.
 */
import { es_numero_finito } from "./orientation-engine.js";

/**
 * Vector unitario vertical del mundo ("arriba" respecto al suelo) en coordenadas del dispositivo.
 */
export function calcular_vector_arriba_dispositivo(beta_deg = 0, gamma_deg = 0) {
  const b = (Number(beta_deg) * Math.PI) / 180;
  const g = (Number(gamma_deg) * Math.PI) / 180;

  const vx = -Math.sin(g) * Math.cos(b);
  const vy = Math.sin(b);
  const vz = Math.cos(g) * Math.cos(b);
  const mag = Math.hypot(vx, vy, vz) || 1;

  return {
    x: vx / mag,
    y: vy / mag,
    z: vz / mag
  };
}

/**
 * Proyecta un vector de aceleración lineal (m/s²) sobre el eje vertical del mundo.
 */
export function proyectar_aceleracion_vertical_mundo(accel, orientacion) {
  if (
    !accel ||
    !orientacion ||
    !es_numero_finito(accel.x) ||
    !es_numero_finito(accel.y) ||
    !es_numero_finito(accel.z) ||
    !es_numero_finito(orientacion.beta) ||
    !es_numero_finito(orientacion.gamma)
  ) {
    return null;
  }

  const u = calcular_vector_arriba_dispositivo(orientacion.beta, orientacion.gamma);
  const dot = Number(accel.x) * u.x + Number(accel.y) * u.y + Number(accel.z) * u.z;
  return Number(dot.toFixed(3));
}

function vector_valido(v) {
  return Boolean(v && es_numero_finito(v.x) && es_numero_finito(v.y) && es_numero_finito(v.z));
}

/**
 * Obtiene la aceleración lineal sin gravedad o la estima de forma validada a partir de `accelerationIncludingGravity`.
 */
export function estimar_aceleracion_lineal(muestra_motion, cfg_shake = {}, estado_gravedad = null) {
  const estado_g = estado_gravedad || { x: 0, y: 0, z: 9.81, muestras: 0 };

  if (!muestra_motion) {
    return {
      fiable: false,
      fuente: "no_disponible",
      lineal: null,
      bruta: null,
      siguiente_gravedad: estado_g,
      motivo: "Sin muestra de acelerómetro"
    };
  }

  const acc = muestra_motion.acceleration;
  const acc_g = muestra_motion.accelerationIncludingGravity;
  const bruta = vector_valido(acc)
    ? { x: Number(acc.x), y: Number(acc.y), z: Number(acc.z) }
    : vector_valido(acc_g)
    ? { x: Number(acc_g.x), y: Number(acc_g.y), z: Number(acc_g.z) }
    : null;

  if (vector_valido(acc)) {
    return {
      fiable: true,
      fuente: "acceleration",
      lineal: { x: Number(acc.x), y: Number(acc.y), z: Number(acc.z) },
      bruta,
      siguiente_gravedad: estado_g,
      motivo: "Aceleración lineal nativa del dispositivo"
    };
  }

  if (vector_valido(acc_g)) {
    const alpha_g = Math.max(0.5, Math.min(0.98, Number(cfg_shake.alpha_gravedad) || 0.85));
    const min_muestras = Number(cfg_shake.min_muestras_gravedad) || 5;
    const g_min = Number(cfg_shake.gravedad_min_ms2) || 7.5;
    const g_max = Number(cfg_shake.gravedad_max_ms2) || 12.2;

    const raw_x = Number(acc_g.x);
    const raw_y = Number(acc_g.y);
    const raw_z = Number(acc_g.z);

    const siguiente_g =
      estado_g.muestras === 0
        ? { x: raw_x, y: raw_y, z: raw_z, muestras: 1 }
        : {
            x: alpha_g * estado_g.x + (1 - alpha_g) * raw_x,
            y: alpha_g * estado_g.y + (1 - alpha_g) * raw_y,
            z: alpha_g * estado_g.z + (1 - alpha_g) * raw_z,
            muestras: estado_g.muestras + 1
          };

    const mag_g = Math.hypot(siguiente_g.x, siguiente_g.y, siguiente_g.z);
    if (siguiente_g.muestras < min_muestras) {
      return {
        fiable: false,
        fuente: "calibrando_gravedad",
        lineal: null,
        bruta,
        siguiente_gravedad: siguiente_g,
        motivo: `Estimando vector de gravedad (${siguiente_g.muestras}/${min_muestras} muestras)`
      };
    }

    if (mag_g < g_min || mag_g > g_max) {
      return {
        fiable: false,
        fuente: "gravedad_no_fiable",
        lineal: null,
        bruta,
        siguiente_gravedad: siguiente_g,
        motivo: `Estimación de gravedad fuera de rango (${mag_g.toFixed(2)} m/s²): sacudidas deshabilitadas`
      };
    }

    return {
      fiable: true,
      fuente: "gravedad_estimada",
      lineal: {
        x: raw_x - siguiente_g.x,
        y: raw_y - siguiente_g.y,
        z: raw_z - siguiente_g.z
      },
      bruta,
      siguiente_gravedad: siguiente_g,
      motivo: `Aceleración lineal estimada (|g|=${mag_g.toFixed(2)} m/s²)`
    };
  }

  return {
    fiable: false,
    fuente: "no_disponible",
    lineal: null,
    bruta: null,
    siguiente_gravedad: estado_g,
    motivo: "Acelerómetro no disponible o valores nulos: sacudida vertical deshabilitada"
  };
}

/**
 * Evalúa una muestra de movimiento para detectar sacudida vertical hacia arriba (SUBIR_BRAZO = 6)
 * o hacia abajo (BAJAR_BRAZO = 5) en dos fases (impulso + frenado contrario) con bloqueo anti-doble-disparo.
 * Función 100% pura.
 */
export function evaluar_sacudida(
  muestra_motion,
  orientacion = null,
  cfg_shake = {},
  estado_previo = null,
  ahora_ms = null
) {
  const prev = estado_previo || {
    fase: "REPOSO",
    direccion_inicial: null,
    inicio_impulso_ms: 0,
    bloqueado_hasta_ms: 0,
    signo_eje_z: 1,
    gravedad: { x: 0, y: 0, z: 9.81, muestras: 0 }
  };

  const ts = es_numero_finito(ahora_ms)
    ? Number(ahora_ms)
    : es_numero_finito(muestra_motion?.timestamp_ms)
    ? Number(muestra_motion.timestamp_ms)
    : 0;

  const est_lin = estimar_aceleracion_lineal(muestra_motion, cfg_shake, prev.gravedad);
  const ori_ref =
    orientacion && es_numero_finito(orientacion.beta) && es_numero_finito(orientacion.gamma)
      ? orientacion
      : null;

  let signo_eje_z = prev.signo_eje_z || 1;
  if (
    prev.fase === "REPOSO" &&
    ori_ref &&
    vector_valido(muestra_motion?.accelerationIncludingGravity)
  ) {
    const acc_g = muestra_motion.accelerationIncludingGravity;
    const u_vec = calcular_vector_arriba_dispositivo(ori_ref.beta, ori_ref.gamma);
    const g_dot_u = Number(acc_g.x) * u_vec.x + Number(acc_g.y) * u_vec.y + Number(acc_g.z) * u_vec.z;
    if (Math.abs(g_dot_u) >= 6.5 && Math.abs(g_dot_u) <= 13.0) {
      signo_eje_z = g_dot_u < 0 ? -1 : 1;
    }
  }

  const base_state = { ...prev, signo_eje_z, gravedad: est_lin.siguiente_gravedad };

  if (!est_lin.fiable || !est_lin.lineal) {
    return {
      detectado: false,
      simbolo: null,
      codigo: null,
      en_reconocimiento: false,
      bloqueado: ts < prev.bloqueado_hasta_ms,
      fiable: false,
      fuente: est_lin.fuente,
      a_vertical_mundo: null,
      lineal: null,
      bruta: est_lin.bruta,
      motivo: est_lin.motivo,
      siguiente_estado: {
        ...base_state,
        fase: "REPOSO",
        direccion_inicial: null,
        inicio_impulso_ms: 0
      }
    };
  }

  if (!ori_ref) {
    return {
      detectado: false,
      simbolo: null,
      codigo: null,
      en_reconocimiento: false,
      bloqueado: ts < prev.bloqueado_hasta_ms,
      fiable: false,
      fuente: est_lin.fuente,
      a_vertical_mundo: null,
      lineal: est_lin.lineal,
      bruta: est_lin.bruta,
      motivo: "Sin orientación válida para proyectar aceleración al eje vertical del mundo",
      siguiente_estado: base_state
    };
  }

  const signo_sac = (cfg_shake.invertir_sacudida ? -1 : 1) * signo_eje_z;
  const a_vert_raw = proyectar_aceleracion_vertical_mundo(est_lin.lineal, ori_ref);
  const a_vert = a_vert_raw !== null ? Number((a_vert_raw * signo_sac).toFixed(3)) : null;

  const umbral = Number(cfg_shake.umbral_ms2) || 5.0;
  const factor_frenado = Number(cfg_shake.factor_frenado) || 0.45;
  const umbral_freno = umbral * factor_frenado;
  const ventana_min = Number(cfg_shake.ventana_min_ms) || 100;
  const ventana_max = Number(cfg_shake.ventana_max_ms) || 300;
  const bloqueo_ms = Number(cfg_shake.bloqueo_ms) || 800;

  // 1. Periodo refractario después de confirmar una sacudida: ignora rebotes y el frenado residual
  if (ts < prev.bloqueado_hasta_ms) {
    return {
      detectado: false,
      simbolo: null,
      codigo: null,
      en_reconocimiento: false,
      bloqueado: true,
      fiable: true,
      fuente: est_lin.fuente,
      a_vertical_mundo: a_vert,
      lineal: est_lin.lineal,
      bruta: est_lin.bruta,
      motivo: `Bloqueo refractario activo (${Math.ceil(prev.bloqueado_hasta_ms - ts)} ms restantes)`,
      siguiente_estado: {
        ...base_state,
        fase: "BLOQUEADO"
      }
    };
  }

  // 2. Esperando fase de frenado tras detectar el impulso inicial
  if (prev.fase === "ESPERANDO_FRENADO") {
    const dt = ts - prev.inicio_impulso_ms;

    if (dt > ventana_max) {
      return {
        detectado: false,
        simbolo: null,
        codigo: null,
        en_reconocimiento: false,
        bloqueado: false,
        fiable: true,
        fuente: est_lin.fuente,
        a_vertical_mundo: a_vert,
        lineal: est_lin.lineal,
        bruta: est_lin.bruta,
        motivo: "Impulso expirado sin fase de frenado válida",
        siguiente_estado: {
          ...base_state,
          fase: "REPOSO",
          direccion_inicial: null,
          inicio_impulso_ms: 0
        }
      };
    }

    const freno_opuesto =
      prev.direccion_inicial === "ARRIBA" ? a_vert <= -umbral_freno : a_vert >= umbral_freno;

    if (dt >= ventana_min && dt <= ventana_max && freno_opuesto) {
      const simbolo = prev.direccion_inicial === "ARRIBA" ? "SACUDIDA_ARRIBA" : "SACUDIDA_ABAJO";
      const codigo = prev.direccion_inicial === "ARRIBA" ? 6 : 5;
      return {
        detectado: true,
        simbolo,
        codigo,
        en_reconocimiento: false,
        bloqueado: true,
        fiable: true,
        fuente: est_lin.fuente,
        a_vertical_mundo: a_vert,
        lineal: est_lin.lineal,
        bruta: est_lin.bruta,
        motivo: `Sacudida ${prev.direccion_inicial.toLowerCase()} confirmada (freno ${a_vert.toFixed(1)} m/s² a los ${Math.round(dt)} ms)`,
        siguiente_estado: {
          ...base_state,
          fase: "BLOQUEADO",
          direccion_inicial: null,
          inicio_impulso_ms: 0,
          bloqueado_hasta_ms: ts + bloqueo_ms
        }
      };
    }

    return {
      detectado: false,
      simbolo: null,
      codigo: null,
      en_reconocimiento: true,
      bloqueado: false,
      fiable: true,
      fuente: est_lin.fuente,
      a_vertical_mundo: a_vert,
      lineal: est_lin.lineal,
      bruta: est_lin.bruta,
      motivo: `Reconociendo sacudida ${prev.direccion_inicial.toLowerCase()} (esperando frenado)`,
      siguiente_estado: base_state
    };
  }

  // 3. Reposo: detectar inicio del impulso vertical
  if (Math.abs(a_vert) >= umbral) {
    const dir = a_vert > 0 ? "ARRIBA" : "ABAJO";
    return {
      detectado: false,
      simbolo: null,
      codigo: null,
      en_reconocimiento: true,
      bloqueado: false,
      fiable: true,
      fuente: est_lin.fuente,
      a_vertical_mundo: a_vert,
      lineal: est_lin.lineal,
      bruta: est_lin.bruta,
      motivo: `Impulso inicial ${dir} detectado (${a_vert.toFixed(1)} m/s²)`,
      siguiente_estado: {
        ...base_state,
        fase: "ESPERANDO_FRENADO",
        direccion_inicial: dir,
        inicio_impulso_ms: ts
      }
    };
  }

  return {
    detectado: false,
    simbolo: null,
    codigo: null,
    en_reconocimiento: false,
    bloqueado: false,
    fiable: true,
    fuente: est_lin.fuente,
    a_vertical_mundo: a_vert,
    lineal: est_lin.lineal,
    bruta: est_lin.bruta,
    motivo: "Sin sacudida vertical",
    siguiente_estado: {
      ...base_state,
      fase: "REPOSO",
      direccion_inicial: null,
      inicio_impulso_ms: 0
    }
  };
}

/**
 * Motor Geométrico Puro de Orientación e Inclinación (5.2 Electrónica Sensorial para IoT).
 *
 * Responsabilidad única (Puntos 5.1–5.4, 9.1 y 11.1):
 * - Cero dependencias del DOM, Canvas, Fetch, WebSocket o listeners de navegador.
 * - Usa matriz de rotación 3D (Z-X'-Y'' según W3C DeviceOrientationEvent) proyectada al marco visual
 *   de pantalla y alineada con el vector de gravedad, eliminando el bloqueo gimbal y la deriva
 *   lateral cuando el teléfono se sostiene vertical (~80°–95°).
 * - Normaliza diferencias relativas (alpha circular -180°..180°), aplica filtro EMA, zona muerta,
 *   histéresis y detección de conflictos entre ejes.
 */

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function es_numero_finito(val) {
  return val !== null && val !== undefined && typeof val !== "boolean" && Number.isFinite(Number(val));
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Calcula la diferencia angular más corta (actual - neutro) normalizada al rango [-180, 180].
 * Maneja correctamente el cruce 359° -> 0° y 0° -> 359° de la brújula (Alpha).
 */
export function diferencia_angular_circular(actual_deg, neutro_deg = 0) {
  const actual = Number(actual_deg);
  const neutro = Number(neutro_deg);
  if (!Number.isFinite(actual) || !Number.isFinite(neutro)) return 0;

  let diff = ((actual - neutro + 180) % 360 + 360) % 360 - 180;
  if (diff === -180) diff = 180;
  return Number(diff.toFixed(2));
}

/**
 * Proyecta (beta, gamma) al marco visual actual del usuario según el ángulo de pantalla (0°, 90°, 180°, 270°).
 */
export function normalizar_orientacion_pantalla(beta_deg, gamma_deg, screen_angle = 0) {
  const beta = Number(beta_deg) || 0;
  const gamma = Number(gamma_deg) || 0;
  const ang = (((Number(screen_angle) || 0) % 360) + 360) % 360;

  if (ang === 90) {
    return { beta: -gamma, gamma: beta };
  }
  if (ang === 180) {
    return { beta: -beta, gamma: -gamma };
  }
  if (ang === 270) {
    return { beta: gamma, gamma: -beta };
  }
  return { beta, gamma };
}

/**
 * Construye la matriz 3x3 de rotación Mundo <- Pantalla Visual (R = Rz(alpha) * Rx(beta) * Ry(gamma) * Rz(-screen_angle)).
 * La fila 2 corresponde al vector unitario World-Up expresado en coordenadas de pantalla.
 */
function construir_matriz_pantalla(alpha_deg, beta_deg, gamma_deg, screen_angle = 0) {
  const a = (Number(alpha_deg) || 0) * DEG_TO_RAD;
  const b = (Number(beta_deg) || 0) * DEG_TO_RAD;
  const g = (Number(gamma_deg) || 0) * DEG_TO_RAD;
  const s = -((((Number(screen_angle) || 0) % 360) + 360) % 360) * DEG_TO_RAD;

  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  const cg = Math.cos(g);
  const sg = Math.sin(g);

  // R = Rz(a) * Rx(b) * Ry(g)
  const r00 = ca * cg - sa * sb * sg;
  const r01 = -sa * cb;
  const r02 = ca * sg + sa * sb * cg;

  const r10 = sa * cg + ca * sb * sg;
  const r11 = ca * cb;
  const r12 = sa * sg - ca * sb * cg;

  const r20 = -cb * sg;
  const r21 = sb;
  const r22 = cb * cg;

  const cs = Math.cos(s);
  const ss = Math.sin(s);

  return [
    [r00 * cs + r01 * ss, -r00 * ss + r01 * cs, r02],
    [r10 * cs + r11 * ss, -r10 * ss + r11 * cs, r12],
    [r20 * cs + r21 * ss, -r20 * ss + r21 * cs, r22]
  ];
}

/**
 * Extrae inclinación sagital (pitch_g), inclinación lateral respecto a la gravedad (lateral_g)
 * y el vector horizontal hacia adelante en coordenadas de pantalla.
 */
function extraer_ejes_gravedad(R_s) {
  const ux = R_s[2][0];
  const uy = R_s[2][1];
  const uz = R_s[2][2];

  const pitch_g = Math.atan2(uy, uz) * RAD_TO_DEG;
  const lateral_g = -Math.asin(clamp(ux, -1, 1)) * RAD_TO_DEG;

  const mag_yz = Math.hypot(uz, uy);
  const d_fwd =
    mag_yz >= 0.05
      ? { x: 0, y: uz / mag_yz, z: -uy / mag_yz }
      : { x: 0, y: 0, z: -1 };

  return { pitch_g, lateral_g, d_fwd };
}

/**
 * Proyecta el vector horizontal calibrado `d_fwd` al plano horizontal del mundo para medir giro de cabina (Alpha).
 */
function calcular_rumbo_horizontal(R_s, d_fwd) {
  const fx = R_s[0][0] * d_fwd.x + R_s[0][1] * d_fwd.y + R_s[0][2] * d_fwd.z;
  const fy = R_s[1][0] * d_fwd.x + R_s[1][1] * d_fwd.y + R_s[1][2] * d_fwd.z;
  if (Math.hypot(fx, fy) < 0.15) return null;
  return Math.atan2(-fx, fy) * RAD_TO_DEG;
}

function construir_referencia_calibracion(alpha_deg, beta_deg, gamma_deg, screen_angle = 0) {
  const R_cal = construir_matriz_pantalla(alpha_deg, beta_deg, gamma_deg, screen_angle);
  const ejes = extraer_ejes_gravedad(R_cal);
  const heading_deg = calcular_rumbo_horizontal(R_cal, ejes.d_fwd);
  return {
    pitch_g: ejes.pitch_g,
    lateral_g: ejes.lateral_g,
    d_fwd: ejes.d_fwd,
    heading_deg
  };
}

/**
 * Captura la postura cómoda del usuario como referencia neutral (cero relativo).
 */
export function capturar_calibracion_neutral(muestra) {
  if (
    !muestra ||
    !es_numero_finito(muestra.alpha) ||
    !es_numero_finito(muestra.beta) ||
    !es_numero_finito(muestra.gamma)
  ) {
    return {
      calibrado: false,
      alpha: 0,
      beta: 0,
      gamma: 0,
      screen_angle: 0,
      timestamp_ms: 0
    };
  }

  const alpha = Number(Number(muestra.alpha).toFixed(2));
  const beta = Number(Number(muestra.beta).toFixed(2));
  const gamma = Number(Number(muestra.gamma).toFixed(2));
  const screen_angle = Number(muestra.screen_angle) || 0;
  const ref_3d = construir_referencia_calibracion(alpha, beta, gamma, screen_angle);

  return {
    calibrado: true,
    alpha,
    beta,
    gamma,
    screen_angle,
    timestamp_ms: Number(muestra.timestamp_ms) || 0,
    ...ref_3d
  };
}

/**
 * Re-centra únicamente el rumbo horizontal (Alpha) manteniendo la inclinación vertical calibrada.
 */
export function recalibrar_rumbo_alpha(calibracion, muestra) {
  if (
    !calibracion?.calibrado ||
    !muestra ||
    !es_numero_finito(muestra.alpha) ||
    !es_numero_finito(muestra.beta) ||
    !es_numero_finito(muestra.gamma)
  ) {
    return calibracion;
  }

  const screen_angle = Number(muestra.screen_angle) || 0;
  const ref_actual = construir_referencia_calibracion(
    Number(muestra.alpha),
    Number(muestra.beta),
    Number(muestra.gamma),
    screen_angle
  );

  if (ref_actual.heading_deg === null) {
    return calibracion;
  }

  return {
    ...calibracion,
    alpha: Number(Number(muestra.alpha).toFixed(2)),
    d_fwd: ref_actual.d_fwd,
    heading_deg: ref_actual.heading_deg
  };
}

function evaluar_eje_con_histeresis({
  valor,
  zona_muerta,
  umbral_activar,
  histeresis,
  simbolo_neg,
  simbolo_pos,
  previo_activo
}) {
  const abs_val = Math.abs(valor);
  const umbral_liberar = Math.max(zona_muerta, umbral_activar - histeresis);

  if (previo_activo === simbolo_neg && valor <= -umbral_liberar) {
    return { estado: "ACTIVO", simbolo: simbolo_neg };
  }
  if (previo_activo === simbolo_pos && valor >= umbral_liberar) {
    return { estado: "ACTIVO", simbolo: simbolo_pos };
  }
  if (valor <= -umbral_activar) {
    return { estado: "ACTIVO", simbolo: simbolo_neg };
  }
  if (valor >= umbral_activar) {
    return { estado: "ACTIVO", simbolo: simbolo_pos };
  }
  if (abs_val <= zona_muerta) {
    return { estado: "NEUTRAL", simbolo: null };
  }
  return { estado: "TRANSICION", simbolo: null };
}

/**
 * Evalúa una muestra angular respecto a la calibración neutral. Función 100% pura.
 */
export function evaluar_orientacion(
  muestra,
  calibracion = null,
  cfg_ori = {},
  estado_previo = null,
  ahora_ms = null
) {
  if (
    !muestra ||
    !es_numero_finito(muestra.alpha) ||
    !es_numero_finito(muestra.beta) ||
    !es_numero_finito(muestra.gamma)
  ) {
    return {
      valido: false,
      es_invalido: true,
      es_neutral: false,
      es_ambiguo: false,
      es_prioritario: true,
      conflicto: false,
      simbolo: "DATOS_INVALIDOS",
      codigo: 9,
      motivo: "Lecturas de orientación nulas o inválidas",
      metricas: {
        alpha_raw: 0,
        beta_raw: 0,
        gamma_raw: 0,
        delta_alpha: 0,
        delta_beta: 0,
        delta_gamma: 0
      },
      siguiente_estado: {
        filtrado: estado_previo?.filtrado || null,
        simbolo_activo: null
      }
    };
  }

  const max_edad_ms = Number(cfg_ori.max_edad_muestra_ms) || 800;
  if (
    es_numero_finito(ahora_ms) &&
    es_numero_finito(muestra.timestamp_ms) &&
    Number(ahora_ms) - Number(muestra.timestamp_ms) > max_edad_ms
  ) {
    return {
      valido: false,
      es_invalido: true,
      es_neutral: false,
      es_ambiguo: false,
      es_prioritario: true,
      conflicto: false,
      simbolo: "DATOS_ATRASADOS",
      codigo: 9,
      motivo: `Muestra de orientación atrasada (> ${max_edad_ms} ms)`,
      metricas: {
        alpha_raw: Number(muestra.alpha),
        beta_raw: Number(muestra.beta),
        gamma_raw: Number(muestra.gamma),
        delta_alpha: 0,
        delta_beta: 0,
        delta_gamma: 0
      },
      siguiente_estado: {
        filtrado: estado_previo?.filtrado || null,
        simbolo_activo: null
      }
    };
  }

  const screen_angle = Number(muestra.screen_angle) || 0;
  const cal = calibracion?.calibrado
    ? calibracion
    : { alpha: 0, beta: 0, gamma: 0, screen_angle };

  const cal_ref =
    cal.d_fwd && es_numero_finito(cal.pitch_g) && es_numero_finito(cal.lateral_g)
      ? cal
      : construir_referencia_calibracion(
          cal.alpha,
          cal.beta,
          cal.gamma,
          cal.screen_angle ?? screen_angle
        );

  const R_curr = construir_matriz_pantalla(muestra.alpha, muestra.beta, muestra.gamma, screen_angle);
  const ejes_curr = extraer_ejes_gravedad(R_curr);
  const rumbo_curr = calcular_rumbo_horizontal(R_curr, cal_ref.d_fwd);

  const signo_inc = cfg_ori.invertir_inclinacion ? -1 : 1;
  const signo_cab = cfg_ori.invertir_cabina ? -1 : 1;

  const raw_delta_alpha =
    rumbo_curr !== null && cal_ref.heading_deg !== null
      ? diferencia_angular_circular(rumbo_curr, cal_ref.heading_deg) * signo_cab
      : estado_previo?.filtrado?.delta_alpha ?? 0;
  const raw_delta_beta = diferencia_angular_circular(ejes_curr.pitch_g, cal_ref.pitch_g) * signo_inc;
  const raw_delta_gamma = (ejes_curr.lateral_g - cal_ref.lateral_g) * signo_inc;

  // Filtro pasa-bajas EMA para atenuar vibración de mano sin amortiguar una primera muestra válida
  const ema_a = Math.max(0.05, Math.min(1, Number(cfg_ori.filtro_ema_alpha) || 0.35));
  const prev_f = estado_previo?.filtrado;
  const delta_alpha = prev_f
    ? prev_f.delta_alpha + ema_a * (raw_delta_alpha - prev_f.delta_alpha)
    : raw_delta_alpha;
  const delta_beta = prev_f
    ? prev_f.delta_beta + ema_a * (raw_delta_beta - prev_f.delta_beta)
    : raw_delta_beta;
  const delta_gamma = prev_f
    ? prev_f.delta_gamma + ema_a * (raw_delta_gamma - prev_f.delta_gamma)
    : raw_delta_gamma;

  const metricas = {
    alpha_raw: Number(Number(muestra.alpha).toFixed(1)),
    beta_raw: Number(Number(muestra.beta).toFixed(1)),
    gamma_raw: Number(Number(muestra.gamma).toFixed(1)),
    delta_alpha: Number(delta_alpha.toFixed(1)),
    delta_beta: Number(delta_beta.toFixed(1)),
    delta_gamma: Number(delta_gamma.toFixed(1))
  };

  const siguiente_base = {
    filtrado: { delta_alpha, delta_beta, delta_gamma }
  };

  const zm_orugas = Number(cfg_ori.zona_muerta_orugas_deg) || 10;
  const act_orugas = Math.max(zm_orugas + 1, Number(cfg_ori.umbral_activar_orugas_deg) || 16);
  const hist_orugas = Number(cfg_ori.histeresis_orugas_deg) || 3;

  const zm_cabina = Number(cfg_ori.zona_muerta_cabina_deg) || 15;
  const act_cabina = Math.max(zm_cabina + 1, Number(cfg_ori.umbral_activar_cabina_deg) || 22);
  const hist_cabina = Number(cfg_ori.histeresis_cabina_deg) || 4;

  const previo_sym = estado_previo?.simbolo_activo || null;

  const eje_pitch = evaluar_eje_con_histeresis({
    valor: delta_beta,
    zona_muerta: zm_orugas,
    umbral_activar: act_orugas,
    histeresis: hist_orugas,
    simbolo_neg: "INCLINAR_ADELANTE",
    simbolo_pos: "INCLINAR_ATRAS",
    previo_activo: previo_sym
  });

  const eje_roll = evaluar_eje_con_histeresis({
    valor: delta_gamma,
    zona_muerta: zm_orugas,
    umbral_activar: act_orugas,
    histeresis: hist_orugas,
    simbolo_neg: "INCLINAR_IZQUIERDA",
    simbolo_pos: "INCLINAR_DERECHA",
    previo_activo: previo_sym
  });

  const eje_yaw = evaluar_eje_con_histeresis({
    valor: delta_alpha,
    zona_muerta: zm_cabina,
    umbral_activar: act_cabina,
    histeresis: hist_cabina,
    simbolo_neg: "ROTAR_CABINA_DER",
    simbolo_pos: "ROTAR_CABINA_IZQ",
    previo_activo: previo_sym
  });

  const activos = [
    ...(eje_pitch.estado === "ACTIVO"
      ? [{ eje: "Beta", simbolo: eje_pitch.simbolo, fuerza: Math.abs(delta_beta) / act_orugas }]
      : []),
    ...(eje_roll.estado === "ACTIVO"
      ? [{ eje: "Gamma", simbolo: eje_roll.simbolo, fuerza: Math.abs(delta_gamma) / act_orugas }]
      : []),
    ...(eje_yaw.estado === "ACTIVO"
      ? [{ eje: "Alpha", simbolo: eje_yaw.simbolo, fuerza: Math.abs(delta_alpha) / act_cabina }]
      : [])
  ];

  // Regla 1: Conflicto real solo cuando compiten >= 3 ejes o dos ejes con fuerza similar (>= 78% del dominante)
  if (activos.length > 1) {
    activos.sort((a, b) => b.fuerza - a.fuerza);
    const ratio_segundo = activos[1].fuerza / Math.max(0.001, activos[0].fuerza);
    if (activos.length >= 3 || ratio_segundo >= 0.78) {
      return {
        valido: true,
        es_invalido: false,
        es_neutral: false,
        es_ambiguo: false,
        es_prioritario: true,
        conflicto: true,
        simbolo: "CONFLICTO_EJES",
        codigo: 9,
        motivo: `Conflicto entre ejes (${activos.map((a) => a.eje).join(" + ")}) -> Detener seguro`,
        metricas,
        siguiente_estado: { ...siguiente_base, simbolo_activo: null }
      };
    }
  }

  // Regla 2: Un eje activo claramente dominante
  if (activos.length >= 1) {
    const mapa_codigos = {
      INCLINAR_ADELANTE: 1,
      INCLINAR_ATRAS: 2,
      ROTAR_CABINA_IZQ: 3,
      ROTAR_CABINA_DER: 4,
      INCLINAR_DERECHA: 7,
      INCLINAR_IZQUIERDA: 8
    };
    const sim = activos[0].simbolo;
    return {
      valido: true,
      es_invalido: false,
      es_neutral: false,
      es_ambiguo: false,
      es_prioritario: false,
      conflicto: false,
      simbolo: sim,
      codigo: mapa_codigos[sim] ?? 9,
      motivo: `Eje ${activos[0].eje} activo (${sim})`,
      metricas,
      siguiente_estado: { ...siguiente_base, simbolo_activo: sim }
    };
  }

  // Regla 3: Todos los ejes dentro de zona muerta -> Neutral (DETENER)
  if (
    eje_pitch.estado === "NEUTRAL" &&
    eje_roll.estado === "NEUTRAL" &&
    eje_yaw.estado === "NEUTRAL"
  ) {
    return {
      valido: true,
      es_invalido: false,
      es_neutral: true,
      es_ambiguo: false,
      es_prioritario: false,
      conflicto: false,
      simbolo: "NEUTRAL",
      codigo: 9,
      motivo: "Teléfono en postura neutral (dentro de zona muerta)",
      metricas,
      siguiente_estado: { ...siguiente_base, simbolo_activo: null }
    };
  }

  // Regla 4: Banda intermedia entre zona muerta y umbral de activación
  return {
    valido: true,
    es_invalido: false,
    es_neutral: false,
    es_ambiguo: true,
    es_prioritario: false,
    conflicto: false,
    simbolo: "TRANSICION",
    codigo: 9,
    motivo: "Inclinación o rotación en banda intermedia",
    metricas,
    siguiente_estado: { ...siguiente_base, simbolo_activo: null }
  };
}

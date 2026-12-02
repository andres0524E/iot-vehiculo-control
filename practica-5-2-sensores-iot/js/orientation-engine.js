/**
 * Motor Geométrico Puro de Orientación e Inclinación (5.2 Electrónica Sensorial para IoT).
 *
 * Responsabilidad única (Puntos 5.1–5.4, 9.1 y 11.1):
 * - Cero dependencias del DOM, Canvas, Fetch, WebSocket o listeners de navegador.
 * - Normaliza orientación de pantalla (portrait/landscape), calcula diferencias relativas
 *   con normalización circular en Alpha (-180°..180°), aplica filtro pasa-bajas EMA,
 *   zona muerta, histéresis y detección de conflictos entre ejes.
 */

export function es_numero_finito(val) {
  return val !== null && val !== undefined && typeof val !== "boolean" && Number.isFinite(Number(val));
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

  return {
    calibrado: true,
    alpha: Number(Number(muestra.alpha).toFixed(2)),
    beta: Number(Number(muestra.beta).toFixed(2)),
    gamma: Number(Number(muestra.gamma).toFixed(2)),
    screen_angle: Number(muestra.screen_angle) || 0,
    timestamp_ms: Number(muestra.timestamp_ms) || 0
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

  const cal = calibracion?.calibrado
    ? calibracion
    : { alpha: 0, beta: 0, gamma: 0, screen_angle: muestra.screen_angle || 0 };

  const ori_norm = normalizar_orientacion_pantalla(
    muestra.beta,
    muestra.gamma,
    muestra.screen_angle ?? 0
  );
  const cal_norm = normalizar_orientacion_pantalla(
    cal.beta,
    cal.gamma,
    cal.screen_angle ?? muestra.screen_angle ?? 0
  );

  const signo_inc = cfg_ori.invertir_inclinacion ? -1 : 1;
  const signo_cab = cfg_ori.invertir_cabina ? -1 : 1;

  const raw_delta_alpha = diferencia_angular_circular(muestra.alpha, cal.alpha) * signo_cab;
  const raw_delta_beta = (ori_norm.beta - cal_norm.beta) * signo_inc;
  const raw_delta_gamma = (ori_norm.gamma - cal_norm.gamma) * signo_inc;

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
    ...(eje_pitch.estado === "ACTIVO" ? [{ eje: "Beta", simbolo: eje_pitch.simbolo }] : []),
    ...(eje_roll.estado === "ACTIVO" ? [{ eje: "Gamma", simbolo: eje_roll.simbolo }] : []),
    ...(eje_yaw.estado === "ACTIVO" ? [{ eje: "Alpha", simbolo: eje_yaw.simbolo }] : [])
  ];

  // Regla 1: Conflicto simultáneo entre más de un eje -> DETENER prioritario
  if (activos.length > 1) {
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

  // Regla 2: Un solo eje activo claramente identificado
  if (activos.length === 1) {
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

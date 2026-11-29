/**
 * Motor Geométrico Puro de Reconocimiento de Gestos (5.1 Visión por Computadora para IoT).
 *
 * Responsabilidad única (Puntos 5.1–5.4 y 9.1):
 * - Cero dependencias del DOM, Canvas, Fetch o WebSocket.
 * - Recibe los 21 puntos anatómicos (landmarks 0..20), lateralidad ("Left" / "Right"),
 *   calibración y configuración de umbrales.
 * - Calcula:
 *   1. Vector de muñeca (0) a MCP medio (9) e inclinación lateral en grados.
 *   2. Ángulos articulares (MCP-PIP-TIP) de los 5 dedos.
 *   3. Distancia normalizada entre punta del pulgar (4) y punta del índice (8) dividida por longitud de palma |0->9|.
 * - Devuelve un objeto determinista con el gesto candidato, métricas geométricas y score heurístico etiquetado.
 */

export const INDICES_LANDMARKS = {
  MUNECA: 0,
  PULGAR_CMC: 1,
  PULGAR_MCP: 2,
  PULGAR_IP: 3,
  PULGAR_TIP: 4,
  INDICE_MCP: 5,
  INDICE_PIP: 6,
  INDICE_DIP: 7,
  INDICE_TIP: 8,
  MEDIO_MCP: 9,
  MEDIO_PIP: 10,
  MEDIO_DIP: 11,
  MEDIO_TIP: 12,
  ANULAR_MCP: 13,
  ANULAR_PIP: 14,
  ANULAR_DIP: 15,
  ANULAR_TIP: 16,
  MENIQUE_MCP: 17,
  MENIQUE_PIP: 18,
  MENIQUE_DIP: 19,
  MENIQUE_TIP: 20
};

/**
 * Calcula la distancia euclidiana 2D/3D entre dos landmarks.
 */
export function calcular_distancia(a, b, usar_z = false) {
  if (!a || !b) return 0;
  const dx = (Number(a.x) || 0) - (Number(b.x) || 0);
  const dy = (Number(a.y) || 0) - (Number(b.y) || 0);
  const dz = usar_z ? (Number(a.z) || 0) - (Number(b.z) || 0) : 0;
  return Math.hypot(dx, dy, dz);
}

/**
 * Calcula el ángulo en grados en el vértice B formado por los puntos A - B - C.
 * 180° = dedo totalmente recto/extendido; < 120° = dedo flexionado.
 */
export function calcular_angulo_articular_deg(a, b, c) {
  if (!a || !b || !c) return 0;
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;

  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 0;

  const cos_theta = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (mag1 * mag2)));
  return (Math.acos(cos_theta) * 180) / Math.PI;
}

/**
 * Calcula el vector 0 -> 9 (muñeca a MCP del dedo medio), su longitud de palma
 * y su ángulo de inclinación respecto al eje vertical hacia arriba (0° = vertical recta).
 * Nota: En coordenadas de imagen (y crece hacia abajo):
 * - inclinacion_deg > 0 cuando la mano se inclina hacia +X
 * - inclinacion_deg < 0 cuando la mano se inclina hacia -X
 */
export function calcular_vector_palma(landmarks) {
  const p0 = landmarks?.[0];
  const p9 = landmarks?.[9];
  if (!p0 || !p9) {
    return { dx: 0, dy: -1, longitud_palma: 0.001, inclinacion_deg: 0, invertida: false };
  }
  const dx = p9.x - p0.x;
  const dy = p9.y - p0.y;
  const longitud_palma = Math.max(0.001, Math.hypot(dx, dy));
  // Respecto al vector vertical hacia arriba (0, -1): atan2(dx, -dy)
  const inclinacion_deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const invertida = dy > 0.02; // muñeca por encima de los nudillos (mano apuntando hacia abajo)
  return { dx, dy, longitud_palma, inclinacion_deg, invertida };
}

/**
 * Evalúa la extensión de cada uno de los 5 dedos combinando ángulo articular y distancia radial a muñeca.
 */
export function analizar_dedos(landmarks, longitud_palma, cfg_geo = {}) {
  const umbral_ext = Number(cfg_geo.angulo_dedo_extendido_deg) || 150;
  const umbral_flex = Number(cfg_geo.angulo_dedo_flexionado_deg) || 120;
  const p0 = landmarks[0];

  // Ángulos de articulación para los 5 dedos
  const ang_pulgar = calcular_angulo_articular_deg(landmarks[1], landmarks[2], landmarks[4]);
  const ang_indice = calcular_angulo_articular_deg(landmarks[5], landmarks[6], landmarks[8]);
  const ang_medio = calcular_angulo_articular_deg(landmarks[9], landmarks[10], landmarks[12]);
  const ang_anular = calcular_angulo_articular_deg(landmarks[13], landmarks[14], landmarks[16]);
  const ang_menique = calcular_angulo_articular_deg(landmarks[17], landmarks[18], landmarks[20]);

  // Para dedos largos (índice a meñique): la punta debe estar más lejos de la muñeca que la articulación PIP
  const evaluar_dedo_largo = (mcp_idx, pip_idx, tip_idx, ang) => {
    const dist_tip = calcular_distancia(p0, landmarks[tip_idx]);
    const dist_pip = calcular_distancia(p0, landmarks[pip_idx]);
    const dist_mcp = calcular_distancia(p0, landmarks[mcp_idx]);
    const ratio_alcance = dist_tip / Math.max(0.001, dist_pip);

    if (ang >= umbral_ext && dist_tip > dist_pip * 1.06 && dist_tip > dist_mcp * 1.18) {
      return true;
    }
    if (ang <= umbral_flex || ratio_alcance < 0.98) {
      return false;
    }
    return dist_tip > dist_pip * 1.12;
  };

  // Para el pulgar: detecta tanto el pulgar abierto hacia afuera como el pulgar levantado junto al índice (palma abierta natural),
  // diferenciándolo claramente de cuando se dobla hacia el centro de la palma (gesto de 4 dedos).
  const dist_pulgar_medio_mcp = calcular_distancia(landmarks[4], landmarks[9]) / longitud_palma;
  const dist_pulgar_indice_mcp = calcular_distancia(landmarks[4], landmarks[5]) / longitud_palma;
  const dist_tip_menique = calcular_distancia(landmarks[4], landmarks[17]);
  const dist_mcp_menique = calcular_distancia(landmarks[2], landmarks[17]);
  const dist_tip_muneca = calcular_distancia(p0, landmarks[4]);
  const dist_mcp_muneca = calcular_distancia(p0, landmarks[2]);

  const pulgar_extendido =
    ang_pulgar >= 122 &&
    dist_tip_muneca > dist_mcp_muneca * 1.18 &&
    dist_pulgar_medio_mcp > 0.40 &&
    dist_pulgar_indice_mcp > 0.25 &&
    dist_tip_menique > dist_mcp_menique * 0.94;

  const indice = evaluar_dedo_largo(5, 6, 8, ang_indice);
  const medio = evaluar_dedo_largo(9, 10, 12, ang_medio);
  const anular = evaluar_dedo_largo(13, 14, 16, ang_anular);
  const menique = evaluar_dedo_largo(17, 18, 20, ang_menique);

  return {
    pulgar: pulgar_extendido,
    indice,
    medio,
    anular,
    menique,
    angulos: {
      pulgar: Math.round(ang_pulgar),
      indice: Math.round(ang_indice),
      medio: Math.round(ang_medio),
      anular: Math.round(ang_anular),
      menique: Math.round(ang_menique)
    },
    total_extendidos:
      (pulgar_extendido ? 1 : 0) +
      (indice ? 1 : 0) +
      (medio ? 1 : 0) +
      (anular ? 1 : 0) +
      (menique ? 1 : 0),
    cuatro_largos_extendidos:
      (indice ? 1 : 0) + (medio ? 1 : 0) + (anular ? 1 : 0) + (menique ? 1 : 0)
  };
}

/**
 * Normaliza la etiqueta de lateralidad considerando si la vista está en modo espejo (selfie).
 * Nota: MediaPipe Tasks Vision HandLandmarker asume por defecto entrada en modo espejo (cámara frontal),
 * por lo que en modo espejo ("selfie") su "Left" corresponde a la mano izquierda real del usuario
 * y su "Right" a la mano derecha real. Si se desactiva espejo (cámara trasera), se invierte.
 */
export function resolver_lateralidad_usuario(handedness_raw, espejo = true, x_promedio = 0.5) {
  const txt = String(handedness_raw || "").trim().toLowerCase();
  if (txt === "left" || txt === "izquierda") {
    return espejo ? "Left" : "Right";
  }
  if (txt === "right" || txt === "derecha") {
    return espejo ? "Right" : "Left";
  }
  return x_promedio < 0.5 ? "Left" : "Right";
}

/**
 * Crea un perfil de calibración a partir de las manos detectadas en posición neutral.
 */
export function calibrar_manos_neutrales(manos_detectadas = []) {
  const calibracion = {
    calibrado: false,
    timestamp: Date.now(),
    Left: { angulo_centro_deg: 0, muneca_y: 0.65, longitud_palma: 0.18 },
    Right: { angulo_centro_deg: 0, muneca_y: 0.65, longitud_palma: 0.18 }
  };

  for (const mano of manos_detectadas) {
    if (!Array.isArray(mano?.landmarks) || mano.landmarks.length < 21) continue;
    const rol = mano.rol_mano === "Right" ? "Right" : "Left";
    const vec = calcular_vector_palma(mano.landmarks);
    calibracion[rol] = {
      angulo_centro_deg: Number(vec.inclinacion_deg.toFixed(2)),
      muneca_y: Number((mano.landmarks[0]?.y ?? 0.65).toFixed(4)),
      longitud_palma: Number(vec.longitud_palma.toFixed(4))
    };
    calibracion.calibrado = true;
  }

  return calibracion;
}

/**
 * Evalúa una sola mano (21 landmarks) y devuelve su gesto candidato y telemetría geométrica.
 * Función 100% pura.
 */
export function evaluar_gesto_mano(
  landmarks,
  rol_mano = "Left",
  opciones = {}
) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) {
    return {
      valido: false,
      rol_mano,
      simbolo: "SIN_MANO",
      es_puno: false,
      ambiguo: true,
      motivo: "Menos de 21 landmarks recibidos",
      score_heuristico: 0
    };
  }

  const cfg_geo = opciones.geometria || {};
  const calib_mano = opciones.calibracion?.[rol_mano] || { angulo_centro_deg: 0, muneca_y: 0.65 };
  const gesto_previo = opciones.gesto_previo || null;

  const vec = calcular_vector_palma(landmarks);
  if (vec.invertida) {
    return {
      valido: true,
      rol_mano,
      simbolo: "AMBIGUO",
      es_puno: false,
      ambiguo: true,
      motivo: "Mano invertida (muñeca arriba de MCP)",
      metricas: {
        inclinacion_deg: Number(vec.inclinacion_deg.toFixed(1)),
        pinch_ratio: 1,
        longitud_palma: Number(vec.longitud_palma.toFixed(3))
      },
      score_heuristico: 0.25
    };
  }

  const dedos = analizar_dedos(landmarks, vec.longitud_palma, cfg_geo);
  const dist_4_8 = calcular_distancia(landmarks[4], landmarks[8]);
  const pinch_ratio = dist_4_8 / vec.longitud_palma;
  const angulo_relativo_deg = vec.inclinacion_deg - (Number(calib_mano.angulo_centro_deg) || 0);

  // Histeresis en pellizco (4-8)
  const pinch_umbral =
    gesto_previo === "DER_LED"
      ? Number(cfg_geo.pinch_liberar_ratio) || 0.44
      : Number(cfg_geo.pinch_activar_ratio) || 0.34;
  const es_pellizco = pinch_ratio <= pinch_umbral;

  // Puño cerrado: los 4 dedos largos flexionados y pulgar cerrado (y no es pellizco aislado con otros dedos arriba)
  const es_puno = dedos.cuatro_largos_extendidos === 0 && !dedos.pulgar;

  const metricas = {
    inclinacion_deg: Number(angulo_relativo_deg.toFixed(1)),
    inclinacion_bruta_deg: Number(vec.inclinacion_deg.toFixed(1)),
    pinch_ratio: Number(pinch_ratio.toFixed(2)),
    longitud_palma: Number(vec.longitud_palma.toFixed(3)),
    dedos_extendidos: dedos.total_extendidos,
    dedos: {
      pulgar: dedos.pulgar,
      indice: dedos.indice,
      medio: dedos.medio,
      anular: dedos.anular,
      menique: dedos.menique
    },
    angulos: dedos.angulos
  };

  if (es_puno) {
    return {
      valido: true,
      rol_mano,
      simbolo: "PUNO_DETENER",
      es_puno: true,
      ambiguo: false,
      motivo: "Puño cerrado detectado (0 dedos extendidos)",
      metricas,
      score_heuristico: 0.96
    };
  }

  // =========================================================================
  // MANO IZQUIERDA -> DESPLAZAMIENTO POR INCLINACIÓN (Avanzar, Retroceder, Izq, Der)
  // =========================================================================
  if (rol_mano === "Left") {
    const umbral_act = Number(cfg_geo.inclinacion_umbral_activar_deg) || 19;
    const hist = Number(cfg_geo.inclinacion_histeresis_deg) || 4;
    const zona_muerta = Number(cfg_geo.inclinacion_zona_muerta_deg) || 13;

    const estaba_izq = gesto_previo === "IZQ_GIRAR_IZQUIERDA";
    const estaba_der = gesto_previo === "IZQ_GIRAR_DERECHA";

    const limite_izq = estaba_izq ? -(umbral_act - hist) : -umbral_act;
    const limite_der = estaba_der ? umbral_act - hist : umbral_act;

    // En vista espejo (selfie), cuando el usuario inclina su mano hacia SU izquierda (lado izquierdo de la pantalla),
    // la coordenada X en el Canvas espejado va a la izquierda; en el frame crudo depende de mirror.
    // Permitimos configurar signo_inclinacion_espejo (-1 para cámara frontal selfie estándar, +1 para coordenadas directas).
    const factor_espejo = opciones.invertir_eje_x_inclinacion ? -1 : 1;
    const ang_usuario = angulo_relativo_deg * factor_espejo;

    // Gesto explícito de Retroceder en mano izquierda:
    // Opción 1: Pulgar + Índice extendidos ("L") o sólo Pulgar e Índice con los demás cerrados
    // Opción 2: Pulgar + Meñique o 2 dedos con palma baja
    if (
      (dedos.pulgar && dedos.indice && !dedos.medio && !dedos.anular && !dedos.menique) ||
      (!dedos.pulgar && dedos.indice && dedos.medio && !dedos.anular && !dedos.menique)
    ) {
      return {
        valido: true,
        rol_mano,
        simbolo: "IZQ_RETROCEDER",
        es_puno: false,
        ambiguo: false,
        motivo: "Mano izquierda en postura de Reversa (2 dedos / L)",
        metricas,
        score_heuristico: 0.91
      };
    }

    // Para desplazamiento por inclinación o avance se requiere palma abierta (>= 4 dedos extendidos)
    if (dedos.cuatro_largos_extendidos >= 3) {
      if (ang_usuario <= limite_izq) {
        return {
          valido: true,
          rol_mano,
          simbolo: "IZQ_GIRAR_IZQUIERDA",
          es_puno: false,
          ambiguo: false,
          motivo: `Inclinación izquierda (${ang_usuario.toFixed(1)}° <= ${limite_izq}°)`,
          metricas,
          score_heuristico: 0.92
        };
      }

      if (ang_usuario >= limite_der) {
        return {
          valido: true,
          rol_mano,
          simbolo: "IZQ_GIRAR_DERECHA",
          es_puno: false,
          ambiguo: false,
          motivo: `Inclinación derecha (${ang_usuario.toFixed(1)}° >= +${limite_der}°)`,
          metricas,
          score_heuristico: 0.92
        };
      }

      if (Math.abs(ang_usuario) <= zona_muerta) {
        return {
          valido: true,
          rol_mano,
          simbolo: "IZQ_AVANZAR",
          es_puno: false,
          ambiguo: false,
          motivo: `Palma izquierda vertical centrada (${ang_usuario.toFixed(1)}° dentro de zona muerta ±${zona_muerta}°)`,
          metricas,
          score_heuristico: 0.94
        };
      }

      return {
        valido: true,
        rol_mano,
        simbolo: "AMBIGUO",
        es_puno: false,
        ambiguo: true,
        motivo: `Inclinación en banda de transición (${ang_usuario.toFixed(1)}°)`,
        metricas,
        score_heuristico: 0.45
      };
    }

    return {
      valido: true,
      rol_mano,
      simbolo: "AMBIGUO",
      es_puno: false,
      ambiguo: true,
      motivo: "Postura de mano izquierda no asignada",
      metricas,
      score_heuristico: 0.35
    };
  }

  // =========================================================================
  // MANO DERECHA -> MECANISMOS Y ACTUADORES (Brazo, Palanca, LED, Sonido)
  // =========================================================================
  // 1. Pellizco Pulgar (4) + Índice (8) con medio/anular/meñique extendidos o semi-abiertos -> LED (código 11)
  if (es_pellizco && (dedos.medio || dedos.anular || dedos.menique || dedos.total_extendidos >= 1)) {
    return {
      valido: true,
      rol_mano,
      simbolo: "DER_LED",
      es_puno: false,
      ambiguo: false,
      motivo: `Pellizco pulgar-índice normalizado (${pinch_ratio.toFixed(2)} <= ${pinch_umbral})`,
      metricas,
      score_heuristico: 0.93
    };
  }

  // 2. 1 Dedo (Solo Índice extendido) -> Subir Brazo (código 6)
  if (dedos.indice && !dedos.medio && !dedos.anular && !dedos.menique && !dedos.pulgar) {
    return {
      valido: true,
      rol_mano,
      simbolo: "DER_SUBIR_BRAZO",
      es_puno: false,
      ambiguo: false,
      motivo: "1 dedo extendido (Índice) -> Subir Brazo",
      metricas,
      score_heuristico: 0.95
    };
  }

  // 3. 2 Dedos (Índice + Medio extendidos, estilo 'V') -> Bajar Brazo (código 5)
  if (dedos.indice && dedos.medio && !dedos.anular && !dedos.menique && !dedos.pulgar) {
    return {
      valido: true,
      rol_mano,
      simbolo: "DER_BAJAR_BRAZO",
      es_puno: false,
      ambiguo: false,
      motivo: "2 dedos extendidos (Índice + Medio) -> Bajar Brazo",
      metricas,
      score_heuristico: 0.94
    };
  }

  // 4. 3 Dedos (Índice + Medio + Anular extendidos) -> Girar Palanca Izquierda (código 3)
  if (dedos.indice && dedos.medio && dedos.anular && !dedos.menique && !dedos.pulgar) {
    return {
      valido: true,
      rol_mano,
      simbolo: "DER_PALANCA_IZQ",
      es_puno: false,
      ambiguo: false,
      motivo: "3 dedos extendidos -> Girar Palanca Izquierda",
      metricas,
      score_heuristico: 0.92
    };
  }

  // 5. 4 Dedos largos extendidos (sin pulgar) -> Girar Palanca Derecha (código 4)
  if (dedos.indice && dedos.medio && dedos.anular && dedos.menique && !dedos.pulgar) {
    return {
      valido: true,
      rol_mano,
      simbolo: "DER_PALANCA_DER",
      es_puno: false,
      ambiguo: false,
      motivo: "4 dedos extendidos (sin pulgar) -> Girar Palanca Derecha",
      metricas,
      score_heuristico: 0.91
    };
  }

  // 6. 5 Dedos extendidos (Palma derecha completa abierta) -> Sonido / Bocina (código 10)
  if (dedos.indice && dedos.medio && dedos.anular && dedos.menique && dedos.pulgar) {
    return {
      valido: true,
      rol_mano,
      simbolo: "DER_SONIDO",
      es_puno: false,
      ambiguo: false,
      motivo: "Palma derecha abierta (5 dedos) -> Sonido",
      metricas,
      score_heuristico: 0.95
    };
  }

  return {
    valido: true,
    rol_mano,
    simbolo: "AMBIGUO",
    es_puno: false,
    ambiguo: true,
    motivo: "Combinación de dedos en mano derecha ambigua",
    metricas,
    score_heuristico: 0.4
  };
}

/**
 * Arbitraje bimanual puro (Puntos 5.3, 5.4, 6.3, 9.1):
 * Recibe las manos detectadas en el fotograma actual y resuelve:
 * - AMBOS_PUNOS -> prioridad inmediata de DETENER.
 * - PUNO_DETENER en cualquiera de las manos -> prioridad inmediata de DETENER.
 * - Conflicto bimanual (ambas manos pidiendo movimientos distintos simultáneamente) -> resuelve con DETENER por seguridad.
 * - Un solo gesto válido y claro -> devuelve el gesto candidato con su código de catálogo.
 */
export function evaluar_fotograma_bimanual(manos_normalizadas = [], opciones = {}) {
  const mapa_gestos = opciones.mapa_gestos || {};
  const previos_por_mano = opciones.gestos_previos_por_mano || {};

  if (!Array.isArray(manos_normalizadas) || manos_normalizadas.length === 0) {
    return {
      simbolo: "SIN_MANOS",
      codigo: 9,
      es_prioritario: false,
      es_perdida_o_ambiguo: true,
      conflicto: false,
      motivo: "Sin manos detectadas en el cuadro",
      score_heuristico: 0,
      manos: { Left: null, Right: null }
    };
  }

  const resultado_manos = { Left: null, Right: null };

  for (const m of manos_normalizadas) {
    const rol = m.rol_mano === "Right" ? "Right" : "Left";
    // Si ya había una mano con el mismo rol en el cuadro, marcamos conflicto de lateralidad duplicada
    if (resultado_manos[rol] !== null) {
      return {
        simbolo: "CONFLICTO_BIMANUAL",
        codigo: 9,
        es_prioritario: true,
        es_perdida_o_ambiguo: true,
        conflicto: true,
        motivo: `Dos manos clasificadas como '${rol}' simultáneamente -> DETENER seguro`,
        score_heuristico: 0,
        manos: resultado_manos
      };
    }

    resultado_manos[rol] = evaluar_gesto_mano(m.landmarks, rol, {
      ...opciones,
      gesto_previo: previos_por_mano[rol] || null
    });
  }

  const izq = resultado_manos.Left;
  const der = resultado_manos.Right;

  // Regla 1: Ambos puños cerrados -> Paro prioritario inmediato
  if (izq?.es_puno && der?.es_puno) {
    const meta = mapa_gestos.AMBOS_PUNOS || { codigo: 9, etiqueta: "Ambos Puños (DETENER)" };
    return {
      simbolo: "AMBOS_PUNOS",
      etiqueta: meta.etiqueta,
      codigo: 9,
      es_prioritario: true,
      es_perdida_o_ambiguo: false,
      conflicto: false,
      motivo: "Ambos puños cerrados detectados -> DETENER prioritario inmediato",
      score_heuristico: 0.99,
      manos: resultado_manos
    };
  }

  // Regla 2: Un puño cerrado en cualquiera de las manos -> DETENER inmediato
  if (izq?.es_puno || der?.es_puno) {
    const meta = mapa_gestos.PUNO_DETENER || { codigo: 9, etiqueta: "Puño Cerrado (DETENER)" };
    return {
      simbolo: "PUNO_DETENER",
      etiqueta: meta.etiqueta,
      codigo: 9,
      es_prioritario: true,
      es_perdida_o_ambiguo: false,
      conflicto: false,
      motivo: `Puño cerrado en mano ${izq?.es_puno ? "izquierda" : "derecha"} -> DETENER`,
      score_heuristico: 0.96,
      manos: resultado_manos
    };
  }

  const izq_activa = izq && !izq.ambiguo && izq.simbolo !== "SIN_MANO";
  const der_activa = der && !der.ambiguo && der.simbolo !== "SIN_MANO";

  // Regla 3: Conflicto bimanual (ambas manos pidiendo movimientos activos a la vez) -> STOP seguro
  if (izq_activa && der_activa) {
    return {
      simbolo: "CONFLICTO_BIMANUAL",
      etiqueta: "Conflicto Bimanual (STOP por Seguridad)",
      codigo: 9,
      es_prioritario: true,
      es_perdida_o_ambiguo: true,
      conflicto: true,
      motivo: `Conflicto: mano izq (${izq.simbolo}) y mano der (${der.simbolo}) activas a la vez -> DETENER`,
      score_heuristico: 0.5,
      manos: resultado_manos
    };
  }

  // Regla 4: Una sola mano con gesto válido y la otra ausente (no ambigua)
  if (izq_activa && !der) {
    const meta = mapa_gestos[izq.simbolo] || { codigo: 9, etiqueta: izq.simbolo };
    return {
      simbolo: izq.simbolo,
      etiqueta: meta.etiqueta,
      codigo: meta.codigo,
      es_prioritario: false,
      es_perdida_o_ambiguo: false,
      conflicto: false,
      motivo: izq.motivo,
      score_heuristico: izq.score_heuristico,
      manos: resultado_manos
    };
  }

  if (der_activa && !izq) {
    const meta = mapa_gestos[der.simbolo] || { codigo: 9, etiqueta: der.simbolo };
    return {
      simbolo: der.simbolo,
      etiqueta: meta.etiqueta,
      codigo: meta.codigo,
      es_prioritario: false,
      es_perdida_o_ambiguo: false,
      conflicto: false,
      motivo: der.motivo,
      score_heuristico: der.score_heuristico,
      manos: resultado_manos
    };
  }

  // Regla 5: Gesto ambiguo en alguna mano presente -> cuenta para el temporizador de 200 ms hacia DETENER
  return {
    simbolo: "AMBIGUO",
    etiqueta: "Gesto Ambiguo / En Transición",
    codigo: 9,
    es_prioritario: false,
    es_perdida_o_ambiguo: true,
    conflicto: false,
    motivo: izq?.motivo || der?.motivo || "Postura ambigua",
    score_heuristico: Math.max(izq?.score_heuristico || 0, der?.score_heuristico || 0),
    manos: resultado_manos
  };
}

/**
 * Generador de landmarks sintéticos deterministas (21 puntos) para el Simulador Local
 * y para las pruebas unitarias obligatorias (Punto 11.2).
 */
export function generar_landmarks_sinteticos(tipo_postura = "PALMA_RECTA", centro_x = 0.5, centro_y = 0.72) {
  // Inicializa 21 puntos base con muñeca en (centro_x, centro_y) y palma de longitud 0.22 hacia arriba
  const pts = Array.from({ length: 21 }, () => ({ x: centro_x, y: centro_y, z: 0 }));

  const rotar = (dx, dy, deg) => {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
      x: Number((centro_x + dx * cos - dy * sin).toFixed(4)),
      y: Number((centro_y + dx * sin + dy * cos).toFixed(4)),
      z: 0
    };
  };

  let angulo_inclinacion = 0;
  let ext = { pulgar: true, indice: true, medio: true, anular: true, menique: true };
  let pellizco = false;
  let invertida = false;

  switch (tipo_postura) {
    case "PUNO":
      ext = { pulgar: false, indice: false, medio: false, anular: false, menique: false };
      break;
    case "INCLINADA_IZQ":
      angulo_inclinacion = -28;
      break;
    case "INCLINADA_DER":
      angulo_inclinacion = 28;
      break;
    case "BANDA_TRANSICION":
      angulo_inclinacion = 16; // Entre zona muerta (13°) y umbral de activación (19°)
      break;
    case "REVERSA_L":
      ext = { pulgar: true, indice: true, medio: false, anular: false, menique: false };
      break;
    case "UN_DEDO_INDICE":
      ext = { pulgar: false, indice: true, medio: false, anular: false, menique: false };
      break;
    case "DOS_DEDOS":
      ext = { pulgar: false, indice: true, medio: true, anular: false, menique: false };
      break;
    case "TRES_DEDOS":
      ext = { pulgar: false, indice: true, medio: true, anular: true, menique: false };
      break;
    case "CUATRO_DEDOS":
      ext = { pulgar: false, indice: true, medio: true, anular: true, menique: true };
      break;
    case "CINCO_DEDOS":
      ext = { pulgar: true, indice: true, medio: true, anular: true, menique: true };
      break;
    case "PELLIZCO_LED":
      ext = { pulgar: true, indice: true, medio: true, anular: true, menique: true };
      pellizco = true;
      break;
    case "MANO_INVERTIDA":
      invertida = true;
      break;
    default:
      break;
  }

  if (invertida) {
    angulo_inclinacion = 180;
  }

  // Muñeca (0)
  pts[0] = rotar(0, 0, angulo_inclinacion);

  // Bases MCP (5, 9, 13, 17)
  const bases_x = { indice: -0.055, medio: 0.0, anular: 0.05, menique: 0.095 };
  const construir_dedo_largo = (mcp_i, pip_i, dip_i, tip_i, bx, esta_ext) => {
    pts[mcp_i] = rotar(bx, -0.20, angulo_inclinacion);
    pts[pip_i] = rotar(bx, -0.29, angulo_inclinacion);
    if (esta_ext) {
      pts[dip_i] = rotar(bx, -0.37, angulo_inclinacion);
      pts[tip_i] = rotar(bx, -0.45, angulo_inclinacion);
    } else {
      // Doblado de regreso hacia la palma (ángulo PIP < 60° y punta más cerca de muñeca que PIP)
      pts[dip_i] = rotar(bx + 0.01, -0.22, angulo_inclinacion);
      pts[tip_i] = rotar(bx + 0.015, -0.16, angulo_inclinacion);
    }
  };

  construir_dedo_largo(5, 6, 7, 8, bases_x.indice, ext.indice);
  construir_dedo_largo(9, 10, 11, 12, bases_x.medio, ext.medio);
  construir_dedo_largo(13, 14, 15, 16, bases_x.anular, ext.anular);
  construir_dedo_largo(17, 18, 19, 20, bases_x.menique, ext.menique);

  // Pulgar (1, 2, 3, 4)
  pts[1] = rotar(-0.045, -0.06, angulo_inclinacion);
  pts[2] = rotar(-0.09, -0.12, angulo_inclinacion);
  if (ext.pulgar) {
    pts[3] = rotar(-0.14, -0.18, angulo_inclinacion);
    pts[4] = rotar(-0.19, -0.24, angulo_inclinacion);
  } else {
    pts[3] = rotar(-0.05, -0.14, angulo_inclinacion);
    pts[4] = rotar(-0.02, -0.15, angulo_inclinacion);
  }

  if (pellizco) {
    // Acercar punta del pulgar (4) e índice (8) a distancia < 0.34 * longitud_palma (0.20)
    pts[3] = rotar(-0.08, -0.26, angulo_inclinacion);
    pts[4] = rotar(-0.06, -0.32, angulo_inclinacion);
    pts[7] = rotar(-0.055, -0.33, angulo_inclinacion);
    pts[8] = rotar(-0.052, -0.325, angulo_inclinacion);
  }

  return pts;
}

/**
 * Motor Geométrico Puro de Reconocimiento de Gestos (integrado en CONTROL).
 */
import { cv_config } from "./cv-config.js";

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

export function calcular_distancia(a, b, usar_z = false) {
  if (!a || !b) return 0;
  const dx = (Number(a.x) || 0) - (Number(b.x) || 0);
  const dy = (Number(a.y) || 0) - (Number(b.y) || 0);
  const dz = usar_z ? (Number(a.z) || 0) - (Number(b.z) || 0) : 0;
  return Math.hypot(dx, dy, dz);
}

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

export function calcular_vector_palma(landmarks) {
  const p0 = landmarks?.[0];
  const p9 = landmarks?.[9];
  if (!p0 || !p9) {
    return { dx: 0, dy: -1, longitud_palma: 0.001, inclinacion_deg: 0, invertida: false };
  }
  const dx = p9.x - p0.x;
  const dy = p9.y - p0.y;
  const longitud_palma = Math.max(0.001, Math.hypot(dx, dy));
  const inclinacion_deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const invertida = dy > 0.02;
  return { dx, dy, longitud_palma, inclinacion_deg, invertida };
}

export function analizar_dedos(landmarks, longitud_palma, cfg_geo = {}) {
  const umbral_ext = Number(cfg_geo.angulo_dedo_extendido_deg) || 150;
  const umbral_flex = Number(cfg_geo.angulo_dedo_flexionado_deg) || 120;
  const p0 = landmarks[0];

  const ang_pulgar = calcular_angulo_articular_deg(landmarks[1], landmarks[2], landmarks[4]);
  const ang_indice = calcular_angulo_articular_deg(landmarks[5], landmarks[6], landmarks[8]);
  const ang_medio = calcular_angulo_articular_deg(landmarks[9], landmarks[10], landmarks[12]);
  const ang_anular = calcular_angulo_articular_deg(landmarks[13], landmarks[14], landmarks[16]);
  const ang_menique = calcular_angulo_articular_deg(landmarks[17], landmarks[18], landmarks[20]);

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

export function evaluar_gesto_mano(landmarks, rol_mano = "Left", opciones = {}) {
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

  const pinch_umbral =
    gesto_previo === "DER_LED"
      ? Number(cfg_geo.pinch_liberar_ratio) || 0.44
      : Number(cfg_geo.pinch_activar_ratio) || 0.34;
  const es_pellizco = pinch_ratio <= pinch_umbral;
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

  if (rol_mano === "Left") {
    const umbral_act = Number(cfg_geo.inclinacion_umbral_activar_deg) || 19;
    const hist = Number(cfg_geo.inclinacion_histeresis_deg) || 4;
    const zona_muerta = Number(cfg_geo.inclinacion_zona_muerta_deg) || 13;

    const estaba_izq = gesto_previo === "IZQ_GIRAR_IZQUIERDA";
    const estaba_der = gesto_previo === "IZQ_GIRAR_DERECHA";

    const limite_izq = estaba_izq ? -(umbral_act - hist) : -umbral_act;
    const limite_der = estaba_der ? umbral_act - hist : umbral_act;

    const factor_espejo = opciones.invertir_eje_x_inclinacion ? -1 : 1;
    const ang_usuario = angulo_relativo_deg * factor_espejo;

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

  if (izq?.es_puno && der?.es_puno) {
    const meta = mapa_gestos.AMBOS_PUNOS || { codigo: 9, etiqueta: "Detener" };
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

  if (izq?.es_puno || der?.es_puno) {
    const meta = mapa_gestos.PUNO_DETENER || { codigo: 9, etiqueta: "Detener" };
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

  if (izq_activa && der_activa) {
    return {
      simbolo: "CONFLICTO_BIMANUAL",
      etiqueta: "Detener (ambas manos)",
      codigo: 9,
      es_prioritario: true,
      es_perdida_o_ambiguo: true,
      conflicto: true,
      motivo: `Conflicto: mano izq (${izq.simbolo}) y mano der (${der.simbolo}) activas a la vez -> DETENER`,
      score_heuristico: 0.5,
      manos: resultado_manos
    };
  }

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

  return {
    simbolo: "AMBIGUO",
    etiqueta: "En pausa",
    codigo: 9,
    es_prioritario: false,
    es_perdida_o_ambiguo: true,
    conflicto: false,
    motivo: izq?.motivo || der?.motivo || "Postura ambigua",
    score_heuristico: Math.max(izq?.score_heuristico || 0, der?.score_heuristico || 0),
    manos: resultado_manos
  };
}

export function generar_landmarks_sinteticos(tipo_postura = "PALMA_RECTA", centro_x = 0.5, centro_y = 0.72) {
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
      angulo_inclinacion = 16;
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

  pts[0] = rotar(0, 0, angulo_inclinacion);

  const bases_x = { indice: -0.055, medio: 0.0, anular: 0.05, menique: 0.095 };
  const construir_dedo_largo = (mcp_i, pip_i, dip_i, tip_i, bx, esta_ext) => {
    pts[mcp_i] = rotar(bx, -0.20, angulo_inclinacion);
    pts[pip_i] = rotar(bx, -0.29, angulo_inclinacion);
    if (esta_ext) {
      pts[dip_i] = rotar(bx, -0.37, angulo_inclinacion);
      pts[tip_i] = rotar(bx, -0.45, angulo_inclinacion);
    } else {
      pts[dip_i] = rotar(bx + 0.01, -0.22, angulo_inclinacion);
      pts[tip_i] = rotar(bx + 0.015, -0.16, angulo_inclinacion);
    }
  };

  construir_dedo_largo(5, 6, 7, 8, bases_x.indice, ext.indice);
  construir_dedo_largo(9, 10, 11, 12, bases_x.medio, ext.medio);
  construir_dedo_largo(13, 14, 15, 16, bases_x.anular, ext.anular);
  construir_dedo_largo(17, 18, 19, 20, bases_x.menique, ext.menique);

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
    pts[3] = rotar(-0.08, -0.26, angulo_inclinacion);
    pts[4] = rotar(-0.06, -0.32, angulo_inclinacion);
    pts[7] = rotar(-0.055, -0.33, angulo_inclinacion);
    pts[8] = rotar(-0.052, -0.325, angulo_inclinacion);
  }

  return pts;
}

export function ejecutar_pruebas_unitarias_geometria() {
  const opciones_base = {
    geometria: cv_config.geometria,
    mapa_gestos: cv_config.mapa_gestos
  };

  const pruebas = [
    {
      nombre: "1. Mano Izq Palma Vertical -> Avanzar (cód 1)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA") }],
          opciones_base
        );
        return { ok: res.simbolo === "IZQ_AVANZAR" && res.codigo === 1, detalle: `${res.simbolo} (cód ${res.codigo})` };
      }
    },
    {
      nombre: "2. Mano Izq Postura 'L' -> Retroceder (cód 2)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("REVERSA_L") }],
          opciones_base
        );
        return { ok: res.simbolo === "IZQ_RETROCEDER" && res.codigo === 2, detalle: `${res.simbolo} (cód ${res.codigo})` };
      }
    },
    {
      nombre: "3. Mano Izq Inclinada -28° -> Giro a la izquierda (cód 8)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("INCLINADA_IZQ") }],
          opciones_base
        );
        return { ok: res.simbolo === "IZQ_GIRAR_IZQUIERDA" && res.codigo === 8, detalle: `${res.simbolo} (cód ${res.codigo})` };
      }
    },
    {
      nombre: "4. Mano Izq Inclinada +28° -> Giro a la derecha (cód 7)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [{ rol_mano: "Left", landmarks: generar_landmarks_sinteticos("INCLINADA_DER") }],
          opciones_base
        );
        return { ok: res.simbolo === "IZQ_GIRAR_DERECHA" && res.codigo === 7, detalle: `${res.simbolo} (cód ${res.codigo})` };
      }
    },
    {
      nombre: "5. Mano Der 1 Dedo -> Subir brazo (cód 6)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE") }],
          opciones_base
        );
        return { ok: res.simbolo === "DER_SUBIR_BRAZO" && res.codigo === 6, detalle: `${res.simbolo} (cód ${res.codigo})` };
      }
    },
    {
      nombre: "6. Mano Der 2 Dedos -> Bajar brazo (cód 5)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("DOS_DEDOS") }],
          opciones_base
        );
        return { ok: res.simbolo === "DER_BAJAR_BRAZO" && res.codigo === 5, detalle: `${res.simbolo} (cód ${res.codigo})` };
      }
    },
    {
      nombre: "7. Mano Der 3/4 Dedos -> Palanca Izq (cód 3) / Der (cód 4)",
      fn: () => {
        const r3 = evaluar_fotograma_bimanual(
          [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("TRES_DEDOS") }],
          opciones_base
        );
        const r4 = evaluar_fotograma_bimanual(
          [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("CUATRO_DEDOS") }],
          opciones_base
        );
        return {
          ok: r3.simbolo === "DER_PALANCA_IZQ" && r3.codigo === 3 && r4.simbolo === "DER_PALANCA_DER" && r4.codigo === 4,
          detalle: `${r3.simbolo} (${r3.codigo}) / ${r4.simbolo} (${r4.codigo})`
        };
      }
    },
    {
      nombre: "8. Mano Der Pellizco (4-8) y 5 Dedos -> Luz LED (11) y Sonido (10)",
      fn: () => {
        const r_led = evaluar_fotograma_bimanual(
          [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PELLIZCO_LED") }],
          opciones_base
        );
        const r_son = evaluar_fotograma_bimanual(
          [{ rol_mano: "Right", landmarks: generar_landmarks_sinteticos("CINCO_DEDOS") }],
          opciones_base
        );
        return {
          ok: r_led.simbolo === "DER_LED" && r_led.codigo === 11 && r_son.simbolo === "DER_SONIDO" && r_son.codigo === 10,
          detalle: `${r_led.simbolo} (${r_led.codigo}) / ${r_son.simbolo} (${r_son.codigo})`
        };
      }
    },
    {
      nombre: "9. Ambos Puños Cerrados -> Detener Prioritario (cód 9)",
      fn: () => {
        const res = evaluar_fotograma_bimanual(
          [
            { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PUNO") },
            { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PUNO") }
          ],
          opciones_base
        );
        return {
          ok: res.simbolo === "AMBOS_PUNOS" && res.codigo === 9 && res.es_prioritario === true,
          detalle: `${res.simbolo} (prioritario=${res.es_prioritario})`
        };
      }
    },
    {
      nombre: "10. Conflicto Bimanual y Pérdida -> Detener Seguro (cód 9)",
      fn: () => {
        const r_conf = evaluar_fotograma_bimanual(
          [
            { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA") },
            { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE") }
          ],
          opciones_base
        );
        const r_perd = evaluar_fotograma_bimanual([], opciones_base);
        return {
          ok: r_conf.conflicto === true && r_conf.codigo === 9 && r_perd.es_perdida_o_ambiguo === true && r_perd.codigo === 9,
          detalle: `conflicto=${r_conf.simbolo}, perdida=${r_perd.simbolo}`
        };
      }
    }
  ];

  const resultados = pruebas.map((p) => {
    const r = p.fn();
    return { nombre: p.nombre, aprobado: Boolean(r.ok), detalle: r.detalle };
  });

  const aprobadas = resultados.filter((r) => r.aprobado).length;
  return {
    total: resultados.length,
    aprobadas,
    fallidas: resultados.length - aprobadas,
    resultados
  };
}

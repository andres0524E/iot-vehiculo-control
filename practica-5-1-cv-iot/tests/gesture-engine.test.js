/**
 * Suite de pruebas unitarias de geometría con landmarks sintéticos (Punto 11.2 y 172).
 * Ejecutable tanto en Node.js (`node tests/gesture-engine.test.js`) como desde la interfaz web.
 */
import { config } from "../js/config.js";
import {
  evaluar_gesto_mano,
  evaluar_fotograma_bimanual,
  generar_landmarks_sinteticos,
  calibrar_manos_neutrales
} from "../js/gesture-engine.js";

export function ejecutar_pruebas_unitarias_geometria() {
  const resultados = [];
  const afirmar = (nombre, condicion, detalle = "") => {
    resultados.push({
      nombre,
      aprobado: Boolean(condicion),
      detalle
    });
  };

  // 1. Mano izquierda: Palma recta -> IZQ_AVANZAR (código 1)
  const lm_palma_recta = generar_landmarks_sinteticos("PALMA_RECTA", 0.3, 0.72);
  const r_avanzar = evaluar_gesto_mano(lm_palma_recta, "Left", { geometria: config.geometria });
  afirmar(
    "Mano Izquierda: Palma vertical centrada -> IZQ_AVANZAR (Cód 1)",
    r_avanzar.simbolo === "IZQ_AVANZAR" && !r_avanzar.ambiguo,
    `Simbolo=${r_avanzar.simbolo}, Inclinacion=${r_avanzar.metricas?.inclinacion_deg}°`
  );

  // 2. Mano izquierda: Inclinación izquierda -> IZQ_GIRAR_IZQUIERDA (código 8)
  const lm_inc_izq = generar_landmarks_sinteticos("INCLINADA_IZQ", 0.3, 0.72);
  const r_izq = evaluar_gesto_mano(lm_inc_izq, "Left", { geometria: config.geometria });
  afirmar(
    "Mano Izquierda: Inclinación -28° -> IZQ_GIRAR_IZQUIERDA (Cód 8)",
    r_izq.simbolo === "IZQ_GIRAR_IZQUIERDA",
    `Simbolo=${r_izq.simbolo}, Inclinacion=${r_izq.metricas?.inclinacion_deg}°`
  );

  // 3. Mano izquierda: Inclinación derecha -> IZQ_GIRAR_DERECHA (código 7)
  const lm_inc_der = generar_landmarks_sinteticos("INCLINADA_DER", 0.3, 0.72);
  const r_der = evaluar_gesto_mano(lm_inc_der, "Left", { geometria: config.geometria });
  afirmar(
    "Mano Izquierda: Inclinación +28° -> IZQ_GIRAR_DERECHA (Cód 7)",
    r_der.simbolo === "IZQ_GIRAR_DERECHA",
    `Simbolo=${r_der.simbolo}, Inclinacion=${r_der.metricas?.inclinacion_deg}°`
  );

  // 4. Mano izquierda: Reversa (L / 2 dedos) -> IZQ_RETROCEDER (código 2)
  const lm_reversa = generar_landmarks_sinteticos("REVERSA_L", 0.3, 0.72);
  const r_rev = evaluar_gesto_mano(lm_reversa, "Left", { geometria: config.geometria });
  afirmar(
    "Mano Izquierda: Postura L (Pulgar+Índice) -> IZQ_RETROCEDER (Cód 2)",
    r_rev.simbolo === "IZQ_RETROCEDER",
    `Simbolo=${r_rev.simbolo}`
  );

  // 5. Mano izquierda: Banda de transición e histéresis (16°)
  const lm_transicion = generar_landmarks_sinteticos("BANDA_TRANSICION", 0.3, 0.72);
  const r_amb = evaluar_gesto_mano(lm_transicion, "Left", { geometria: config.geometria });
  const r_hist = evaluar_gesto_mano(lm_transicion, "Left", {
    geometria: config.geometria,
    gesto_previo: "IZQ_GIRAR_DERECHA"
  });
  afirmar(
    "Zona muerta e histéresis: 16° es AMBIGUO en reposo pero mantiene IZQ_GIRAR_DERECHA si ya estaba activo",
    r_amb.simbolo === "AMBIGUO" && r_hist.simbolo === "IZQ_GIRAR_DERECHA",
    `SinPrevio=${r_amb.simbolo}, ConHisteresis=${r_hist.simbolo}`
  );

  // 6. Mano derecha: 1 a 5 dedos y pellizco
  const r_subir = evaluar_gesto_mano(generar_landmarks_sinteticos("UN_DEDO_INDICE", 0.7, 0.72), "Right", {
    geometria: config.geometria
  });
  const r_bajar = evaluar_gesto_mano(generar_landmarks_sinteticos("DOS_DEDOS", 0.7, 0.72), "Right", {
    geometria: config.geometria
  });
  const r_pal_izq = evaluar_gesto_mano(generar_landmarks_sinteticos("TRES_DEDOS", 0.7, 0.72), "Right", {
    geometria: config.geometria
  });
  const r_pal_der = evaluar_gesto_mano(generar_landmarks_sinteticos("CUATRO_DEDOS", 0.7, 0.72), "Right", {
    geometria: config.geometria
  });
  const r_sonido = evaluar_gesto_mano(generar_landmarks_sinteticos("CINCO_DEDOS", 0.7, 0.72), "Right", {
    geometria: config.geometria
  });
  const r_led = evaluar_gesto_mano(generar_landmarks_sinteticos("PELLIZCO_LED", 0.7, 0.72), "Right", {
    geometria: config.geometria
  });

  afirmar(
    "Mano Derecha: 1..5 dedos y pellizco 4-8 mapean a Subir/Bajar Brazo, Palanca Izq/Der, Sonido y LED",
    r_subir.simbolo === "DER_SUBIR_BRAZO" &&
      r_bajar.simbolo === "DER_BAJAR_BRAZO" &&
      r_pal_izq.simbolo === "DER_PALANCA_IZQ" &&
      r_pal_der.simbolo === "DER_PALANCA_DER" &&
      r_sonido.simbolo === "DER_SONIDO" &&
      r_led.simbolo === "DER_LED",
    `1=${r_subir.simbolo}, 2=${r_bajar.simbolo}, 3=${r_pal_izq.simbolo}, 4=${r_pal_der.simbolo}, 5=${r_sonido.simbolo}, Pinch=${r_led.simbolo}`
  );

  // 7. Mano invertida -> Rechazo seguro como AMBIGUO
  const r_inv = evaluar_gesto_mano(generar_landmarks_sinteticos("MANO_INVERTIDA"), "Left", {
    geometria: config.geometria
  });
  afirmar(
    "Mano Invertida (muñeca sobre MCP) -> Rechazada como AMBIGUO",
    r_inv.ambiguo === true && r_inv.simbolo === "AMBIGUO",
    r_inv.motivo
  );

  // 8. Ambos puños -> Prioridad inmediata AMBOS_PUNOS (código 9)
  const r_ambos_punos = evaluar_fotograma_bimanual(
    [
      { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PUNO", 0.3, 0.72) },
      { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("PUNO", 0.7, 0.72) }
    ],
    { geometria: config.geometria, mapa_gestos: config.mapa_gestos }
  );
  afirmar(
    "Arbitraje Bimanual: Ambos puños cerrados -> AMBOS_PUNOS prioritario (Cód 9)",
    r_ambos_punos.simbolo === "AMBOS_PUNOS" && r_ambos_punos.codigo === 9 && r_ambos_punos.es_prioritario === true,
    r_ambos_punos.motivo
  );

  // 9. Conflicto bimanual (Izquierda pide Avanzar y Derecha pide Subir Brazo a la vez) -> STOP seguro
  const r_conflicto = evaluar_fotograma_bimanual(
    [
      { rol_mano: "Left", landmarks: generar_landmarks_sinteticos("PALMA_RECTA", 0.3, 0.72) },
      { rol_mano: "Right", landmarks: generar_landmarks_sinteticos("UN_DEDO_INDICE", 0.7, 0.72) }
    ],
    { geometria: config.geometria, mapa_gestos: config.mapa_gestos }
  );
  afirmar(
    "Arbitraje Bimanual: Conflicto entre ambas manos activas -> CONFLICTO_BIMANUAL (STOP Cód 9)",
    r_conflicto.conflicto === true && r_conflicto.codigo === 9 && r_conflicto.es_prioritario === true,
    r_conflicto.motivo
  );

  // 10. Calibración de centro
  const calib = calibrar_manos_neutrales([{ rol_mano: "Left", landmarks: lm_inc_der }]);
  const r_calibrada = evaluar_gesto_mano(lm_inc_der, "Left", {
    geometria: config.geometria,
    calibracion: calib
  });
  afirmar(
    "Calibración de centro neutral: mano inclinada +28° pasa a 0° relativo tras calibrar -> IZQ_AVANZAR",
    calib.calibrado && r_calibrada.simbolo === "IZQ_AVANZAR",
    `AnguloRelativo=${r_calibrada.metricas?.inclinacion_deg}°`
  );

  const total = resultados.length;
  const aprobadas = resultados.filter((r) => r.aprobado).length;
  return { total, aprobadas, fallidas: total - aprobadas, resultados };
}

// Si se ejecuta directamente desde Node CLI
if (typeof process !== "undefined" && process.argv?.[1]?.includes("gesture-engine.test.js")) {
  const resumen = ejecutar_pruebas_unitarias_geometria();
  for (const r of resumen.resultados) {
    console.log(`${r.aprobado ? "[PASS]" : "[FAIL]"} ${r.nombre} (${r.detalle})`);
  }
  console.log(`\nResultado final: ${resumen.aprobadas}/${resumen.total} pruebas aprobadas.`);
  process.exit(resumen.fallidas === 0 ? 0 : 1);
}

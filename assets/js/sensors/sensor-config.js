/**
 * Configuración del módulo de Control Sensorial 5.2 integrado en CONTROL.
 */
export const sensor_config = {
  origen_control: "WEB-SENSORES-5.2",

  orientacion: {
    zona_muerta_orugas_deg: 10,
    umbral_activar_orugas_deg: 16,
    histeresis_orugas_deg: 3,
    zona_muerta_cabina_deg: 15,
    umbral_activar_cabina_deg: 18,
    histeresis_cabina_deg: 3,
    filtro_ema_alpha: 0.35,
    max_edad_muestra_ms: 800,
    invertir_inclinacion: false,
    invertir_cabina: false
  },

  sacudida: {
    umbral_ms2: 3.4,
    factor_frenado: 0.30,
    ventana_min_ms: 25,
    ventana_max_ms: 400,
    bloqueo_ms: 800,
    pulso_simulado_ms: 1200,
    alpha_gravedad: 0.85,
    min_muestras_gravedad: 5,
    gravedad_min_ms2: 7.5,
    gravedad_max_ms2: 12.2,
    invertir_sacudida: false
  },

  control_seguro: {
    confirmacion_estable_ms: 250,
    cooldown_transicion_ms: 450,
    confirmacion_neutral_ms: 160,
    debounce_tactil_ms: 350,
    perdida_sensor_ms: 700,
    iniciar_modo_local: true,
    iniciar_armado: false
  },

  catalogo_respaldo: [
    { id_comando: 1, codigo: 1, nombre: "AVANZAR", descripcion: "d-1 avanzar", activo: 1 },
    { id_comando: 2, codigo: 2, nombre: "RETROCEDER", descripcion: "s-2 retroceder", activo: 1 },
    { id_comando: 3, codigo: 3, nombre: "GIRAR_PALANCA_IZQUIERDA", descripcion: "w-3 girar palanca izquierda", activo: 1 },
    { id_comando: 4, codigo: 4, nombre: "GIRAR_PALANCA_DERECHA", descripcion: "a-4 girar palanca derecha", activo: 1 },
    { id_comando: 5, codigo: 5, nombre: "BAJAR_BRAZO", descripcion: "i-5 baja el brazo", activo: 1 },
    { id_comando: 6, codigo: 6, nombre: "SUBIR_BRAZO", descripcion: "k-6 sube el brazo", activo: 1 },
    { id_comando: 7, codigo: 7, nombre: "GIRAR_DERECHA", descripcion: "j-7 girar derecha", activo: 1 },
    { id_comando: 8, codigo: 8, nombre: "GIRAR_IZQUIERDA", descripcion: "l-8 girar izquierda", activo: 1 },
    { id_comando: 9, codigo: 9, nombre: "DETENER", descripcion: "0-9 detener todo", activo: 1 },
    { id_comando: 10, codigo: 10, nombre: "SONIDO", descripcion: "e-10 sonido", activo: 1 },
    { id_comando: 11, codigo: 11, nombre: "LED", descripcion: "c-11 encender led en q2", activo: 1 },
    { id_comando: 12, codigo: 12, nombre: "DEMO_SOFTWARE", descripcion: "r-12 secuencia demo por software", activo: 1 },
    { id_comando: 17, codigo: 13, nombre: "giro 90 izq", descripcion: "giro de noventa grados a la izquierda", activo: 1 },
    { id_comando: 18, codigo: 14, nombre: "giro 90 der", descripcion: "giro de noventa grados a la derecha", activo: 1 },
    { id_comando: 19, codigo: 15, nombre: "vuelta 360", descripcion: "vuelta completa de trecientos sesenta grados", activo: 1 }
  ],

  mapa_gestos: {
    NEUTRAL: {
      simbolo: "NEUTRAL",
      etiqueta: "Detener",
      postura_corta: "Teléfono centrado en zona neutral",
      eje: "Neutral",
      codigo: 9,
      nombre_comando: "Detener",
      es_prioritario: true
    },
    INCLINAR_ADELANTE: {
      simbolo: "INCLINAR_ADELANTE",
      etiqueta: "Avanzar",
      postura_corta: "Inclinar arriba hacia delante (Beta < -16°)",
      eje: "Beta (Orugas)",
      codigo: 1,
      nombre_comando: "Avanzar"
    },
    INCLINAR_ATRAS: {
      simbolo: "INCLINAR_ATRAS",
      etiqueta: "Retroceder",
      postura_corta: "Inclinar hacia ti / atrás (Beta > +16°)",
      eje: "Beta (Orugas)",
      codigo: 2,
      nombre_comando: "Retroceder"
    },
    INCLINAR_IZQUIERDA: {
      simbolo: "INCLINAR_IZQUIERDA",
      etiqueta: "Giro a la izquierda",
      postura_corta: "Inclinar lateralmente a la izq. (Gamma < -16°)",
      eje: "Gamma (Orugas)",
      codigo: 8,
      nombre_comando: "Giro a la izquierda"
    },
    INCLINAR_DERECHA: {
      simbolo: "INCLINAR_DERECHA",
      etiqueta: "Giro a la derecha",
      postura_corta: "Inclinar lateralmente a la der. (Gamma > +16°)",
      eje: "Gamma (Orugas)",
      codigo: 7,
      nombre_comando: "Giro a la derecha"
    },
    ROTAR_CABINA_IZQ: {
      simbolo: "ROTAR_CABINA_IZQ",
      etiqueta: "Palanca a la izquierda",
      postura_corta: "Girar horizontalmente izq. como brújula (Alpha > +18°)",
      eje: "Alpha (Cabina)",
      codigo: 3,
      nombre_comando: "Palanca a la izquierda"
    },
    ROTAR_CABINA_DER: {
      simbolo: "ROTAR_CABINA_DER",
      etiqueta: "Palanca a la derecha",
      postura_corta: "Girar horizontalmente der. como brújula (Alpha < -18°)",
      eje: "Alpha (Cabina)",
      codigo: 4,
      nombre_comando: "Palanca a la derecha"
    },
    SACUDIDA_ARRIBA: {
      simbolo: "SACUDIDA_ARRIBA",
      etiqueta: "Subir brazo",
      postura_corta: "Subir el teléfono recto arriba como elevador sin inclinar (pulso 1.2 s)",
      eje: "Aceleración Z+",
      codigo: 6,
      nombre_comando: "Subir brazo"
    },
    SACUDIDA_ABAJO: {
      simbolo: "SACUDIDA_ABAJO",
      etiqueta: "Bajar brazo",
      postura_corta: "Bajar el teléfono recto abajo como elevador sin inclinar (pulso 1.2 s)",
      eje: "Aceleración Z-",
      codigo: 5,
      nombre_comando: "Bajar brazo"
    }
  }
};

/**
 * Configuración centralizada de la aplicación 5.1 Visión por Computadora para IoT.
 * Sin secretos, claves AWS, contraseñas de RDS ni tokens privilegiados.
 */
export const config = {
  // Contratos reales verificados en AWS EC2 + FastAPI + Amazon RDS
  api_base_url: "https://3.214.170.24.nip.io",
  ws_base_url: "wss://3.214.170.24.nip.io",
  swagger_url: "https://3.214.170.24.nip.io/docs",
  id_vehiculo: 1,
  nombre_vehiculo_default: "Excavator 3000",
  origen_control: "WEB-CV-5.1",

  // Parámetros de red y reconexión
  http_timeout_ms: 6000,
  health_poll_interval_ms: 15000,
  ws_reconnect_base_ms: 2000,
  ws_reconnect_max_ms: 16000,

  // Versiones fijas y compatibles de MediaPipe Tasks Vision
  mediapipe: {
    version: "0.10.14",
    wasm_base_url: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
    model_asset_path:
      "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    num_hands: 2,
    min_hand_detection_confidence: 0.6,
    min_hand_presence_confidence: 0.6,
    min_tracking_confidence: 0.55
  },

  // Parámetros temporales y geométricos (valores iniciales ajustables)
  control_seguro: {
    confirmacion_estable_ms: 250,
    perdida_o_ambiguedad_ms: 200,
    cooldown_mismo_comando_ms: 900,
    iniciar_modo_local: true,
    iniciar_armado: false
  },

  geometria: {
    // Ángulo de inclinación del vector muñeca(0) -> MCP medio(9) respecto a la vertical (grados)
    inclinacion_zona_muerta_deg: 13,
    inclinacion_umbral_activar_deg: 19,
    inclinacion_histeresis_deg: 4,
    // Distancia normalizada por longitud de palma |0->9| para pellizco pulgar(4)-índice(8)
    pinch_activar_ratio: 0.34,
    pinch_liberar_ratio: 0.44,
    // Umbral de ángulo (grados) en articulación PIP para considerar dedo extendido vs flexionado
    angulo_dedo_extendido_deg: 150,
    angulo_dedo_flexionado_deg: 120,
    // Desplazamiento vertical relativo de muñeca respecto al centro calibrado para avanzar/retroceder
    avance_delta_y_umbral: 0.10
  },

  // Rutas del contrato REST y WSS existente (21 APIs)
  endpoints: {
    salud: "/",
    vehiculo: (id) => `/vehiculos/${id}`,
    comandos: (id) => `/vehiculos/${id}/comandos`,
    estado: (id) => `/vehiculos/${id}/estado`,
    historial: (id) => `/vehiculos/${id}/historial`,
    movimientos: "/movimientos",
    ws_vehiculo: (id) => `/ws/vehiculos/${id}`
  },

  // Catálogo de respaldo sincronizado con la tabla `comandos` de Amazon RDS (Vehículo 1)
  catalogo_respaldo: [
    { id_comando: 1, codigo: 1, nombre: "avanzar", descripcion: "Tracción continua hacia adelante", activo: 1 },
    { id_comando: 2, codigo: 2, nombre: "retroceder", descripcion: "Tracción continua en reversa", activo: 1 },
    { id_comando: 3, codigo: 3, nombre: "girar_palanca_izquierda", descripcion: "Rotación de cabina a la izquierda", activo: 1 },
    { id_comando: 4, codigo: 4, nombre: "girar_palanca_derecha", descripcion: "Rotación de cabina a la derecha", activo: 1 },
    { id_comando: 5, codigo: 5, nombre: "bajar_brazo", descripcion: "Descenso hidráulico del brazo", activo: 1 },
    { id_comando: 6, codigo: 6, nombre: "subir_brazo", descripcion: "Elevación hidráulica del brazo", activo: 1 },
    { id_comando: 7, codigo: 7, nombre: "girar_derecha", descripcion: "Giro continuo de orugas a la derecha", activo: 1 },
    { id_comando: 8, codigo: 8, nombre: "girar_izquierda", descripcion: "Giro continuo de orugas a la izquierda", activo: 1 },
    { id_comando: 9, codigo: 9, nombre: "detener", descripcion: "Parada prioritaria inmediata (0x0000)", activo: 1 },
    { id_comando: 10, codigo: 10, nombre: "sonido", descripcion: "Bocina / Alerta acústica", activo: 1 },
    { id_comando: 11, codigo: 11, nombre: "led", descripcion: "Reflector LED frontal", activo: 1 },
    { id_comando: 17, codigo: 13, nombre: "giro 90 izq", descripcion: "Giro cronometrado 90° izquierda", activo: 1 },
    { id_comando: 18, codigo: 14, nombre: "giro 90 der", descripcion: "Giro cronometrado 90° derecha", activo: 1 },
    { id_comando: 19, codigo: 15, nombre: "vuelta 360", descripcion: "Giro completo 360°", activo: 1 }
  ],

  // Tabla oficial de correspondencia entre símbolos gestuales y nombres amigables para el usuario
  mapa_gestos: {
    AMBOS_PUNOS: {
      simbolo: "AMBOS_PUNOS",
      etiqueta: "Detener",
      postura_corta: "Ambos puños cerrados",
      mano: "Ambas",
      codigo: 9,
      nombre_comando: "Detener",
      es_prioritario: true
    },
    PUNO_DETENER: {
      simbolo: "PUNO_DETENER",
      etiqueta: "Detener",
      postura_corta: "Puño cerrado",
      mano: "Cualquiera",
      codigo: 9,
      nombre_comando: "Detener",
      es_prioritario: true
    },
    IZQ_AVANZAR: {
      simbolo: "IZQ_AVANZAR",
      etiqueta: "Avanzar",
      postura_corta: "Palma abierta recta",
      mano: "Izquierda",
      codigo: 1,
      nombre_comando: "Avanzar"
    },
    IZQ_RETROCEDER: {
      simbolo: "IZQ_RETROCEDER",
      etiqueta: "Retroceder",
      postura_corta: "Pulgar e índice (L)",
      mano: "Izquierda",
      codigo: 2,
      nombre_comando: "Retroceder"
    },
    IZQ_GIRAR_IZQUIERDA: {
      simbolo: "IZQ_GIRAR_IZQUIERDA",
      etiqueta: "Giro a la izquierda",
      postura_corta: "Palma inclinada a la izq.",
      mano: "Izquierda",
      codigo: 8,
      nombre_comando: "Giro a la izquierda"
    },
    IZQ_GIRAR_DERECHA: {
      simbolo: "IZQ_GIRAR_DERECHA",
      etiqueta: "Giro a la derecha",
      postura_corta: "Palma inclinada a la der.",
      mano: "Izquierda",
      codigo: 7,
      nombre_comando: "Giro a la derecha"
    },
    DER_SUBIR_BRAZO: {
      simbolo: "DER_SUBIR_BRAZO",
      etiqueta: "Subir brazo",
      postura_corta: "1 dedo (índice)",
      mano: "Derecha",
      codigo: 6,
      nombre_comando: "Subir brazo"
    },
    DER_BAJAR_BRAZO: {
      simbolo: "DER_BAJAR_BRAZO",
      etiqueta: "Bajar brazo",
      postura_corta: "2 dedos (índice y medio)",
      mano: "Derecha",
      codigo: 5,
      nombre_comando: "Bajar brazo"
    },
    DER_PALANCA_IZQ: {
      simbolo: "DER_PALANCA_IZQ",
      etiqueta: "Palanca a la izquierda",
      postura_corta: "3 dedos extendidos",
      mano: "Derecha",
      codigo: 3,
      nombre_comando: "Palanca a la izquierda"
    },
    DER_PALANCA_DER: {
      simbolo: "DER_PALANCA_DER",
      etiqueta: "Palanca a la derecha",
      postura_corta: "4 dedos extendidos",
      mano: "Derecha",
      codigo: 4,
      nombre_comando: "Palanca a la derecha"
    },
    DER_LED: {
      simbolo: "DER_LED",
      etiqueta: "Luz LED",
      postura_corta: "Pellizco pulgar e índice",
      mano: "Derecha",
      codigo: 11,
      nombre_comando: "Luz LED"
    },
    DER_SONIDO: {
      simbolo: "DER_SONIDO",
      etiqueta: "Sonido",
      postura_corta: "Palma abierta (5 dedos)",
      mano: "Derecha",
      codigo: 10,
      nombre_comando: "Sonido"
    }
  }
};

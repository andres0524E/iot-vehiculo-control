/**
 * Configuración centralizada de la aplicación 5.3 IA para IoT (Control por voz).
 * Sin secretos ni API keys en el frontend.
 */
export const config = {
  api_base_url: "https://3.214.170.24.nip.io",
  ws_base_url: "wss://3.214.170.24.nip.io",
  swagger_url: "https://3.214.170.24.nip.io/docs",
  // Ruta HTTPS del servicio auxiliar FastAPI en EC2 detrás de Nginx (ej. /voice -> 127.0.0.1:8001)
  voice_api_base_url: "https://3.214.170.24.nip.io",
  id_vehiculo: 1,
  nombre_vehiculo_default: "Excavator 3000",
  origen_control: "WEB-VOZ-IA-5.3",

  http_timeout_ms: 6000,
  ai_timeout_ms: 16000,
  health_poll_interval_ms: 15000,
  ws_reconnect_base_ms: 2000,
  ws_reconnect_max_ms: 16000,
  ws_max_intentos: 10,

  audio: {
    max_duracion_s: 8,
    max_bytes: 2 * 1024 * 1024
  },

  control_seguro: {
    duracion_min_ms: 500,
    duracion_max_ms: 1000,
    pulso_default_ms: 750,
    iniciar_modo_local: true,
    iniciar_armado: false
  },

  endpoints: {
    salud: "/",
    vehiculo: (id) => `/vehiculos/${id}`,
    comandos: (id) => `/vehiculos/${id}/comandos`,
    estado: (id) => `/vehiculos/${id}/estado`,
    historial: (id) => `/vehiculos/${id}/historial`,
    movimientos: "/movimientos",
    ws_vehiculo: (id) => `/ws/vehiculos/${id}`,
    voice_health: "/voice/health",
    voice_interpret: "/voice/interpret"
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

  guia_frases: [
    { codigo: "1", comando: "Avanzar", ejemplos: '"Avanza", "Mueve hacia delante"', duracion: "Continuo hasta Detener" },
    { codigo: "2", comando: "Retroceder", ejemplos: '"Retrocede", "Ve hacia atrás"', duracion: "Continuo hasta Detener" },
    { codigo: "8", comando: "Giro a la izquierda", ejemplos: '"Gira a la izquierda"', duracion: "Continuo hasta Detener" },
    { codigo: "7", comando: "Giro a la derecha", ejemplos: '"Gira a la derecha"', duracion: "Continuo hasta Detener" },
    { codigo: "3", comando: "Palanca izquierda", ejemplos: '"Gira la palanca a la izquierda", "Cabina izquierda"', duracion: "Continuo hasta Detener" },
    { codigo: "4", comando: "Palanca derecha", ejemplos: '"Gira la palanca a la derecha", "Cabina derecha"', duracion: "Continuo hasta Detener" },
    { codigo: "6", comando: "Subir brazo", ejemplos: '"Sube el brazo", "Levanta la pala"', duracion: "Pulso 500–1000 ms -> Detener" },
    { codigo: "5", comando: "Bajar brazo", ejemplos: '"Baja el brazo", "Baja la pala"', duracion: "Pulso 500–1000 ms -> Detener" },
    { codigo: "11", comando: "Luz LED", ejemplos: '"Prende la luz", "Enciende el LED"', duracion: "Pulso auxiliar" },
    { codigo: "10", comando: "Sonido", ejemplos: '"Toca el claxon", "Activa sonido"', duracion: "Pulso auxiliar" },
    { codigo: "13", comando: "Giro 90° izq.", ejemplos: '"Gira noventa grados a la izquierda"', duracion: "Pulso auxiliar" },
    { codigo: "14", comando: "Giro 90° der.", ejemplos: '"Gira noventa grados a la derecha"', duracion: "Pulso auxiliar" },
    { codigo: "15", comando: "Vuelta 360°", ejemplos: '"Da una vuelta completa de 360"', duracion: "Pulso auxiliar" },
    { codigo: "9", comando: "Detener", ejemplos: '"Detente", "Alto", "Para todo"', duracion: "Directo / prioritario" }
  ]
};

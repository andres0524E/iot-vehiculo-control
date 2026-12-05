/**
 * Configuración del Gemelo Digital 3D (Excavator 3000 - modelo 1/64 "970").
 * Carpeta aislada: reutiliza los endpoints y WebSocket existentes de AWS.
 */
export const twin_config = {
  api_base_url: "https://3.214.170.24.nip.io",
  ws_base_url: "wss://3.214.170.24.nip.io",
  id_vehiculo: 1,
  origen_envio: "WEB-3D-TWIN",
  broadcast_channel: "excavator3000-twin-v1",
  storage_session_key: "iot_vehiculo_session_v3",
  storage_guest_token_key: "iot_guest_trial_token",
  http_timeout_ms: 6000,
  ws_reconnect_delay_ms: 2000,
  ws_reconnect_max_delay_ms: 15000,
  ws_ping_interval_ms: 25000,

  catalogo_comandos: [
    { id_comando: 1, codigo: 1, nombre: "AVANZAR", etiqueta: "Avanzar" },
    { id_comando: 2, codigo: 2, nombre: "RETROCEDER", etiqueta: "Retroceder" },
    { id_comando: 3, codigo: 3, nombre: "GIRAR_PALANCA_IZQUIERDA", etiqueta: "Cabina Izquierda" },
    { id_comando: 4, codigo: 4, nombre: "GIRAR_PALANCA_DERECHA", etiqueta: "Cabina Derecha" },
    { id_comando: 5, codigo: 5, nombre: "BAJAR_BRAZO", etiqueta: "Bajar Brazo" },
    { id_comando: 6, codigo: 6, nombre: "SUBIR_BRAZO", etiqueta: "Subir Brazo" },
    { id_comando: 7, codigo: 7, nombre: "GIRAR_DERECHA", etiqueta: "Girar Derecha" },
    { id_comando: 8, codigo: 8, nombre: "GIRAR_IZQUIERDA", etiqueta: "Girar Izquierda" },
    { id_comando: 9, codigo: 9, nombre: "DETENER", etiqueta: "Detener" },
    { id_comando: 10, codigo: 10, nombre: "SONIDO", etiqueta: "Sonido" },
    { id_comando: 11, codigo: 11, nombre: "LED", etiqueta: "Luz LED" },
    { id_comando: 12, codigo: 12, nombre: "DEMO_SOFTWARE", etiqueta: "Secuencia Demo" },
    { id_comando: 17, codigo: 13, nombre: "giro 90 izq", etiqueta: "Giro 90° Izquierda" },
    { id_comando: 18, codigo: 14, nombre: "giro 90 der", etiqueta: "Giro 90° Derecha" },
    { id_comando: 19, codigo: 15, nombre: "vuelta 360", etiqueta: "Vuelta 360°" }
  ],

  cinematica: {
    linear_speed: 1.85,
    turn_speed_rad: 1.25,
    turret_speed_rad: 1.45,
    arm_speed: 0.68,
    arena_radius: 10.5,
    turn_90_duration_s: 1.25,
    turn_360_duration_s: 3.1,
    horn_pulse_duration_s: 0.95
  }
};

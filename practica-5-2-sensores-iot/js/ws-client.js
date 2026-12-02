/**
 * Cliente WebSocket Seguro (WSS) con reconexión exponencial y límite (Puntos 6.2, 8.1–8.5).
 *
 * Responsabilidad única:
 * - Conectar a `wss://3.214.170.24.nip.io/ws/vehiculos/{id}`.
 * - Manejar open, message, error y close con espera creciente y límite máximo de intentos.
 * - Filtrar tramas por vehículo y notificar desconexión inesperada para desarmar envío por seguridad.
 */
import { config } from "./config.js";

export class WsClient {
  constructor(callbacks = {}) {
    this.on_status_change = callbacks.on_status_change || null;
    this.on_event_received = callbacks.on_event_received || null;
    this.on_unexpected_disconnect = callbacks.on_unexpected_disconnect || null;

    this.socket = null;
    this.id_vehiculo = config.id_vehiculo;
    this.en_linea = false;
    this.manual_close = false;
    this.intentos_reconexion = 0;
    this.max_intentos = Number(config.ws_max_intentos) || 10;
    this.reconnect_timer = null;
  }

  conectar(id_vehiculo = config.id_vehiculo, reiniciar_intentos = false) {
    this.id_vehiculo = Number(id_vehiculo) || config.id_vehiculo;
    this.manual_close = false;
    if (reiniciar_intentos) {
      this.intentos_reconexion = 0;
    }
    this._limpiar_timer();

    if (this.socket) {
      try {
        this.socket.onclose = null;
        this.socket.onerror = null;
        this.socket.close();
      } catch (_e) {}
      this.socket = null;
    }

    const ws_url = `${config.ws_base_url}${config.endpoints.ws_vehiculo(this.id_vehiculo)}`;
    this.on_status_change?.("connecting", "Conectando WSS...");

    try {
      this.socket = new WebSocket(ws_url);

      this.socket.onopen = () => {
        this.en_linea = true;
        this.intentos_reconexion = 0;
        this.on_status_change?.("online", "En línea");
      };

      this.socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (!payload || typeof payload !== "object") return;

          if (
            payload.id_vehiculo !== undefined &&
            Number(payload.id_vehiculo) !== Number(this.id_vehiculo)
          ) {
            return;
          }

          this.on_event_received?.(payload);
        } catch (_err) {
          // Ignora tramas no JSON
        }
      };

      this.socket.onerror = () => {
        this.en_linea = false;
        this.on_status_change?.("offline", "Error WSS");
      };

      this.socket.onclose = () => {
        const estaba_en_linea = this.en_linea;
        this.en_linea = false;
        this.on_status_change?.("offline", "Desconectado");

        if (!this.manual_close) {
          if (estaba_en_linea) {
            this.on_unexpected_disconnect?.("Sesión WebSocket WSS interrumpida");
          }
          this._programar_reconexion();
        }
      };
    } catch (_error) {
      this.en_linea = false;
      this.on_status_change?.("offline", "No disponible");
      this._programar_reconexion();
    }
  }

  _programar_reconexion() {
    this._limpiar_timer();
    if (this.intentos_reconexion >= this.max_intentos) {
      this.on_status_change?.("offline", "Sin reconexión (pulsa Verificar red)");
      return;
    }

    this.intentos_reconexion += 1;
    const espera_ms = Math.min(
      config.ws_reconnect_max_ms,
      config.ws_reconnect_base_ms * Math.pow(1.5, Math.min(6, this.intentos_reconexion - 1))
    );
    const seg = (espera_ms / 1000).toFixed(1);
    this.on_status_change?.("connecting", `Reconectando (${seg}s)`);

    this.reconnect_timer = setTimeout(() => {
      this.conectar(this.id_vehiculo);
    }, espera_ms);
  }

  _limpiar_timer() {
    if (this.reconnect_timer) {
      clearTimeout(this.reconnect_timer);
      this.reconnect_timer = null;
    }
  }

  desconectar() {
    this.manual_close = true;
    this.en_linea = false;
    this._limpiar_timer();
    if (this.socket) {
      try {
        this.socket.close();
      } catch (_e) {}
      this.socket = null;
    }
    this.on_status_change?.("offline", "Cerrado manual");
  }
}

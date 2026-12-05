/**
 * Conector en tiempo real para el Gemelo Digital 3D.
 * Escucha AWS WSS (/ws/vehiculos/{id}), consulta el estado inicial REST,
 * escucha BroadcastChannel local y permite envío opcional a AWS.
 */
import { twin_config } from "./twin-config.js";
import { normalizar_comando_directo, normalizar_evento_ws, obtener_catalogo_por_codigo } from "./command-normalizer.js";

export class TwinSync {
  constructor({ onWsStatus = null, onCommandEvent = null, onDemoMeta = null } = {}) {
    this.onWsStatus = onWsStatus;
    this.onCommandEvent = onCommandEvent;
    this.onDemoMeta = onDemoMeta;

    this.id_vehiculo = Number(twin_config.id_vehiculo);
    this.socket = null;
    this.reconnect_timer = null;
    this.ping_timer = null;
    this.manual_close = false;
    this.intentos_reconexion = 0;
    this.tuvo_conexion_previa = false;
    this.estado_ws = "offline";
    this.recibio_estado_inicial_ws = false;

    this.channel = null;
    this._claves_vistas = [];
  }

  iniciar() {
    this._iniciar_broadcast_channel();
    this.conectar_ws();
    this.consultar_estado_inicial();
  }

  _leer_auth_local() {
    let token = "";
    let guest_token = "";
    try {
      const raw = localStorage.getItem(twin_config.storage_session_key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.token && !String(parsed.token).startsWith("jwt_local_")) {
          token = String(parsed.token);
        }
      }
      const gt = localStorage.getItem(twin_config.storage_guest_token_key);
      if (gt) guest_token = String(gt);
    } catch (_err) {
      // localStorage no disponible o corrupto
    }
    return { token, guest_token };
  }

  _construir_url_ws() {
    const base = `${twin_config.ws_base_url}/ws/vehiculos/${this.id_vehiculo}`;
    const params = new URLSearchParams();
    const auth = this._leer_auth_local();
    if (auth.token) params.set("token", auth.token);
    if (auth.guest_token) params.set("guest_token", auth.guest_token);
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  _construir_headers_rest(extra = {}) {
    const headers = { Accept: "application/json", ...extra };
    const auth = this._leer_auth_local();
    if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
    if (auth.guest_token) headers["X-Guest-Token"] = auth.guest_token;
    return headers;
  }

  _iniciar_broadcast_channel() {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      this.channel = new BroadcastChannel(twin_config.broadcast_channel);
      this.channel.onmessage = (event) => {
        const d = event?.data;
        if (!d || typeof d !== "object") return;
        const norm = normalizar_comando_directo({
          codigo: d.codigo,
          comando: d.comando,
          id_comando: d.id_comando,
          origen: d.origen || "LOCAL-3D",
          timestamp: d.timestamp
        });
        if (norm) {
          this.onCommandEvent?.(norm);
        }
      };
    } catch (_err) {
      this.channel = null;
    }
  }

  async consultar_estado_inicial() {
    try {
      const res = await fetch(`${twin_config.api_base_url}/vehiculos/${this.id_vehiculo}/estado`, {
        headers: this._construir_headers_rest()
      });
      if (!res.ok) return;
      const data = await res.json();
      if (this.recibio_estado_inicial_ws) return;
      const norm = normalizar_comando_directo({
        codigo: data?.codigo,
        comando: data?.comando,
        id_comando: data?.id_comando,
        origen: data?.origen || "Amazon RDS",
        es_estado_inicial: true,
        timestamp: data?.fecha_actualizacion
      });
      if (norm) {
        this.onCommandEvent?.(norm);
      }
    } catch (_err) {
      // Si AWS está offline, la escena 3D sigue operando localmente sin error bloqueante
    }
  }

  conectar_ws() {
    this.manual_close = false;
    this._limpiar_timers();

    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const url = this._construir_url_ws();
    this._emitir_estado("connecting", this.tuvo_conexion_previa ? "Reconectando WSS..." : "Conectando WSS...");

    try {
      this.socket = new WebSocket(url);

      this.socket.onopen = () => {
        this.tuvo_conexion_previa = true;
        this.intentos_reconexion = 0;
        this._emitir_estado("online", "AWS WSS En línea");
        this.ping_timer = setInterval(() => {
          if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send("ping");
          }
        }, twin_config.ws_ping_interval_ms);
      };

      this.socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          this._procesar_trama_ws(payload);
        } catch (_err) {
          // Ignora tramas no JSON
        }
      };

      this.socket.onerror = () => {
        this._emitir_estado("offline", "WSS sin conexión");
      };

      this.socket.onclose = (ev) => {
        this.socket = null;
        this._limpiar_ping();
        if (ev && (ev.code === 4401 || ev.code === 4403 || ev.code === 4003 || ev.code === 4008)) {
          this.manual_close = true;
          this._emitir_estado("offline", ev.code === 4008 ? "Prueba expirada" : "WSS requiere sesión");
          return;
        }
        this._emitir_estado("offline", "WSS desconectado");
        if (!this.manual_close) {
          this._programar_reconexion();
        }
      };
    } catch (_err) {
      this.socket = null;
      this._emitir_estado("offline", "WSS no disponible");
      if (!this.manual_close) {
        this._programar_reconexion();
      }
    }
  }

  _procesar_trama_ws(payload) {
    if (!payload || typeof payload !== "object") return;
    if (payload.id_vehiculo !== undefined && Number(payload.id_vehiculo) !== this.id_vehiculo) {
      return;
    }

    const norm = normalizar_evento_ws(payload);
    if (!norm) return;

    if (norm.tipo === "meta") {
      if (norm.evento !== "pong") {
        this.onDemoMeta?.(norm);
      }
      return;
    }

    if (norm.es_estado_inicial) {
      this.recibio_estado_inicial_ws = true;
      this.onCommandEvent?.(norm);
      return;
    }

    const dedup_key = norm.id_historial
      ? `hist:${norm.id_historial}`
      : `${norm.codigo}:${norm.timestamp}:${norm.origen_raw}:${norm.paso_actual ?? ""}`;
    if (this._claves_vistas.includes(dedup_key)) return;
    this._claves_vistas.push(dedup_key);
    if (this._claves_vistas.length > 60) {
      this._claves_vistas.shift();
    }

    this.onCommandEvent?.(norm);
  }

  async enviar_comando_aws(codigo) {
    const ref = obtener_catalogo_por_codigo(codigo);
    if (!ref) {
      throw new Error(`Código no reconocido: ${codigo}`);
    }

    const res = await fetch(`${twin_config.api_base_url}/movimientos`, {
      method: "POST",
      headers: this._construir_headers_rest({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        id_vehiculo: this.id_vehiculo,
        id_comando: ref.id_comando,
        origen: twin_config.origen_envio
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || `HTTP ${res.status}`);
    }

    // Emitir localmente sin duplicar si llega el mismo id_historial por WSS
    const norm = normalizar_comando_directo({
      codigo: data?.codigo ?? ref.codigo,
      comando: data?.comando ?? ref.nombre,
      id_comando: data?.id_comando ?? ref.id_comando,
      id_historial: data?.id_historial ?? null,
      origen: data?.origen || twin_config.origen_envio,
      timestamp: data?.fecha_hora || new Date().toISOString()
    });
    if (norm) {
      if (norm.id_historial) {
        this._claves_vistas.push(`hist:${norm.id_historial}`);
      }
      this.onCommandEvent?.(norm);
    }
    return data;
  }

  _emitir_estado(estado, texto) {
    this.estado_ws = estado;
    this.onWsStatus?.(estado, texto);
  }

  _programar_reconexion() {
    this._limpiar_reconnect();
    const espera = Math.min(
      twin_config.ws_reconnect_delay_ms * Math.pow(2, this.intentos_reconexion),
      twin_config.ws_reconnect_max_delay_ms
    );
    this.intentos_reconexion += 1;
    this.reconnect_timer = setTimeout(() => {
      this.conectar_ws();
    }, espera);
  }

  _limpiar_reconnect() {
    if (this.reconnect_timer) {
      clearTimeout(this.reconnect_timer);
      this.reconnect_timer = null;
    }
  }

  _limpiar_ping() {
    if (this.ping_timer) {
      clearInterval(this.ping_timer);
      this.ping_timer = null;
    }
  }

  _limpiar_timers() {
    this._limpiar_reconnect();
    this._limpiar_ping();
  }

  desconectar() {
    this.manual_close = true;
    this._limpiar_timers();
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.channel?.close();
    this.channel = null;
  }
}

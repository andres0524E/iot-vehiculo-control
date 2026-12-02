/**
 * Cliente HTTP REST Modular hacia AWS EC2 FastAPI y Adaptador DIP (Puntos 7.1–7.5, 9.3, 11.1).
 *
 * Responsabilidad única:
 * - Centralizar Fetch con async/await, AbortController (timeout), validación de JSON
 *   y manejo de códigos HTTP.
 * - Enviar movimientos exclusivamente vía POST /movimientos (jamás por GET).
 * - Exponer un adaptador desacoplado compatible con CONTROL para reutilizar el mismo contrato.
 */
import { config } from "./config.js";

export class ApiClient {
  constructor() {
    this.base_url = config.api_base_url;
    this.timeout_ms = config.http_timeout_ms;
    this.token_jwt = null;
  }

  establecer_token(token) {
    this.token_jwt = token ? String(token).trim() : null;
  }

  async _request(endpoint, options = {}, timeout_override = null) {
    const controller = new AbortController();
    const ms = Number(timeout_override || this.timeout_ms) || 6000;
    const timer = setTimeout(() => controller.abort(), ms);

    const url = `${this.base_url}${endpoint}`;
    const headers = {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(this.token_jwt ? { Authorization: `Bearer ${this.token_jwt}` } : {}),
      ...(options.headers || {})
    };

    try {
      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal
      });

      let data = null;
      const content_type = response.headers.get("content-type") || "";
      if (content_type.includes("application/json")) {
        try {
          data = await response.json();
        } catch (_json_err) {
          const invalid_err = new Error("Respuesta JSON inválida desde el servidor AWS");
          invalid_err.status = 502;
          throw invalid_err;
        }
      } else {
        const text = await response.text();
        data = { detail: text };
      }

      if (!response.ok) {
        const msg =
          data && typeof data === "object" && (data.detail || data.mensaje)
            ? String(data.detail || data.mensaje)
            : `Error HTTP ${response.status}`;
        const err = new Error(msg);
        err.status = response.status;
        err.is_db_error =
          msg.toLowerCase().includes("error db") ||
          msg.toLowerCase().includes("pymysql") ||
          msg.toLowerCase().includes("rds") ||
          msg.toLowerCase().includes("stored procedure");
        throw err;
      }

      return { status: response.status, data };
    } catch (error) {
      if (error.name === "AbortError") {
        const timeout_err = new Error(`Timeout (${ms} ms) agotado hacia AWS EC2`);
        timeout_err.status = 408;
        timeout_err.is_network_error = true;
        throw timeout_err;
      }
      if (!error.status) {
        error.is_network_error = true;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async verificar_salud_api(timeout_ms = 5000) {
    const { data } = await this._request(config.endpoints.salud, { method: "GET", cache: "no-store" }, timeout_ms);
    return data;
  }

  async obtener_vehiculo(id_vehiculo = config.id_vehiculo) {
    const { data } = await this._request(config.endpoints.vehiculo(id_vehiculo), { method: "GET", cache: "no-store" });
    return data;
  }

  async obtener_comandos(id_vehiculo = config.id_vehiculo) {
    const { data } = await this._request(config.endpoints.comandos(id_vehiculo), { method: "GET", cache: "no-store" });
    return Array.isArray(data) ? data : [];
  }

  async obtener_estado(id_vehiculo = config.id_vehiculo) {
    const { data } = await this._request(config.endpoints.estado(id_vehiculo), { method: "GET", cache: "no-store" });
    return data;
  }

  async enviar_movimiento(id_comando, id_vehiculo = config.id_vehiculo, origen = config.origen_control) {
    const id_cmd_num = Number(id_comando);
    const id_veh_num = Number(id_vehiculo);
    if (!Number.isInteger(id_cmd_num) || id_cmd_num <= 0) {
      throw new Error(`Identificador de comando inválido: ${id_comando}`);
    }
    if (!Number.isInteger(id_veh_num) || id_veh_num <= 0) {
      throw new Error(`Identificador de vehículo inválido: ${id_vehiculo}`);
    }

    const payload = {
      id_vehiculo: id_veh_num,
      id_comando: id_cmd_num,
      origen: String(origen || config.origen_control).slice(0, 40)
    };

    const { status, data } = await this._request(config.endpoints.movimientos, {
      method: "POST",
      body: JSON.stringify(payload)
    });

    return {
      http_status: status,
      ...data
    };
  }
}

/**
 * Adaptador de Inversión de Dependencias (DIP - Puntos 9.3 y 11.1):
 * Permite conectar CommandController con este ApiClient o con el ApiClient de CONTROL sin duplicar contratos.
 */
export function crear_adaptador_comandos_rest(api_client) {
  return {
    async enviar_comando(id_comando, id_vehiculo = config.id_vehiculo, origen = config.origen_control) {
      return await api_client.enviar_movimiento(id_comando, id_vehiculo, origen);
    }
  };
}

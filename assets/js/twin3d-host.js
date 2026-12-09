/**
 * Anfitrión único de WebGL/Three.js compartido entre Control, Gestos, Sensor, Voz IA y Monitoreo.
 * Mantiene una sola instancia de Excavator3DScene y la reubica dinámicamente en el
 * contenedor visible de la pestaña activa, con protección contra duplicados, eventos
 * obsoletos, caída WSS y pantalla completa.
 */
import { twin_config } from "../../excavadora-3d/js/twin-config.js";
import { normalizar_comando_directo, normalizar_evento_ws } from "../../excavadora-3d/js/command-normalizer.js";
import { ExcavatorKinematics } from "../../excavadora-3d/js/excavator-kinematics.js";
import { SoundFx } from "../../excavadora-3d/js/sound-fx.js";

const CAM_PRESETS = [
  { id: "orbit", label: "3/4" },
  { id: "front", label: "Frente" },
  { id: "top", label: "Arriba" }
];

const SLOTS_POR_VISTA = {
  control: "slot-3d-control",
  gestos: "slot-3d-gestos",
  sensor: "slot-3d-sensor",
  voz: "slot-3d-voz",
  monitoreo: "slot-3d-monitoreo"
};

export class Twin3DHost {
  constructor() {
    this.id_vehiculo = Number(twin_config.id_vehiculo);
    this.kinematics = new ExcavatorKinematics();
    this.sound_fx = new SoundFx();
    this.scene_3d = null;
    this.vista_actual = "control";
    this.cam_idx = 0;
    this.raf_id = null;
    this.last_ts = performance.now();

    this._hist_vistos = [];
    this._ultimo_rest_sin_id = null;
    this._ultimo_wss_ms = 0;
    this._ultimo_fue_remoto = false;
    this._fps_frames = 0;
    this._fps_last_ts = performance.now();
    this._fps_actual = 0;
    this._channel = null;

    this.stage_el = this._crear_dom_stage();
    this.canvas_wrap = this.stage_el.querySelector(".twin3d-canvas-wrap");
    this.fallback_el = this.stage_el.querySelector(".twin3d-fallback");
    this.badge_src = this.stage_el.querySelector(".twin3d-src-badge");
    this.lbl_cmd = this.stage_el.querySelector(".twin3d-cmd-label");
    this.chip_led = this.stage_el.querySelector(".twin3d-chip-led");
    this.chip_sound = this.stage_el.querySelector(".twin3d-chip-sound");
    this.chip_angles = this.stage_el.querySelector(".twin3d-chip-angles");
    this.chip_est = this.stage_el.querySelector(".twin3d-chip-est");
    this.btn_cam = this.stage_el.querySelector(".twin3d-btn-cam");
    this.btn_reset = this.stage_el.querySelector(".twin3d-btn-reset");
    this.btn_fs = this.stage_el.querySelector(".twin3d-btn-fs");

    this._vincular_eventos_hud();
  }

  _crear_dom_stage() {
    const el = document.createElement("div");
    el.id = "twin3d-shared-stage";
    el.className = "twin3d-stage";
    el.innerHTML = `
      <div class="twin3d-canvas-wrap"></div>
      <div class="twin3d-fallback" hidden>
        <i class="bi bi-box" aria-hidden="true"></i>
        <span>Vista 3D no disponible en este navegador</span>
      </div>
      <div class="twin3d-hud-top">
        <div class="twin3d-status-pill">
          <span class="twin3d-src-badge src-local">Listo</span>
          <strong class="twin3d-cmd-label">En espera</strong>
        </div>
        <div class="twin3d-actions">
          <button type="button" class="twin3d-mini-btn twin3d-btn-cam" title="Cambiar ángulo de cámara">
            <i class="bi bi-camera-video" aria-hidden="true"></i>
            <span>3/4</span>
          </button>
          <button type="button" class="twin3d-mini-btn twin3d-btn-reset" title="Restablecer vista 3D (solo visual, no mueve el vehículo físico)">
            <i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
          </button>
          <button type="button" class="twin3d-mini-btn twin3d-btn-fs" title="Pantalla completa 3D" aria-label="Pantalla completa 3D">
            <i class="bi bi-fullscreen" aria-hidden="true"></i>
          </button>
        </div>
      </div>
      <div class="twin3d-hud-bottom">
        <span class="twin3d-mini-chip twin3d-chip-led"><i class="bi bi-lightbulb-fill" aria-hidden="true"></i> LED ON</span>
        <span class="twin3d-mini-chip twin3d-chip-sound"><i class="bi bi-volume-up-fill" aria-hidden="true"></i> SONIDO</span>
        <span class="twin3d-mini-chip twin3d-chip-angles">0° · Cab 0° · Brazo 45%</span>
        <span class="twin3d-mini-chip twin3d-chip-est" title="Sin encoders físicos en el microcontrolador">Pose estimada</span>
      </div>
    `;
    return el;
  }

  _vincular_eventos_hud() {
    this.btn_cam?.addEventListener("click", () => {
      this.cam_idx = (this.cam_idx + 1) % CAM_PRESETS.length;
      const preset = CAM_PRESETS[this.cam_idx];
      const txt = this.btn_cam.querySelector("span");
      if (txt) txt.textContent = preset.label;
      this.scene_3d?.setCameraPreset(preset.id, true);
    });

    this.btn_reset?.addEventListener("click", () => {
      this.kinematics.reiniciar_posicion();
      this.scene_3d?.centerOnExcavator();
      this._actualizar_hud(this.kinematics.obtener_snapshot());
    });

    if (this.btn_fs) {
      if (typeof document !== "undefined" && document.fullscreenEnabled === false) {
        this.btn_fs.hidden = true;
      } else {
        this.btn_fs.addEventListener("click", async () => {
          try {
            if (document.fullscreenElement === this.stage_el) {
              await document.exitFullscreen();
            } else {
              await this.stage_el.requestFullscreen();
            }
          } catch (_err) {
            // Pantalla completa no permitida por el navegador
          }
        });
      }
    }

    if (typeof document !== "undefined") {
      document.addEventListener("fullscreenchange", this._on_fullscreen_change);
    }
  }

  _on_fullscreen_change = () => {
    const activo = document.fullscreenElement === this.stage_el;
    const icon = this.btn_fs?.querySelector("i");
    if (icon) {
      icon.className = activo ? "bi bi-fullscreen-exit" : "bi bi-fullscreen";
    }
    this._reajustar_tamano();
  };

  establecer_vehiculo(id_vehiculo) {
    const id_num = Number(id_vehiculo);
    if (!id_num || id_num === this.id_vehiculo) return;
    this.id_vehiculo = id_num;
    this._hist_vistos = [];
    this._ultimo_rest_sin_id = null;
    this._ultimo_wss_ms = 0;
    this._ultimo_fue_remoto = false;
    this.kinematics.reiniciar_posicion();
    this._actualizar_hud(this.kinematics.obtener_snapshot());
  }

  async iniciar() {
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this._channel = new BroadcastChannel(twin_config.broadcast_channel);
      } catch (_err) {
        this._channel = null;
      }
    }

    this.montar_en_vista(this.vista_actual);

    try {
      const mod = await import("../../excavadora-3d/js/excavator-scene.js");
      const Excavator3DScene = mod.Excavator3DScene;
      this.scene_3d = new Excavator3DScene(this.canvas_wrap, {
        compact: true,
        initialPreset: "orbit",
        onReady: () => {
          if (this.fallback_el) this.fallback_el.hidden = true;
          this.scene_3d?.setPaused(!SLOTS_POR_VISTA[this.vista_actual]);
          this._reajustar_tamano();
        },
        onError: () => {
          if (this.fallback_el) this.fallback_el.hidden = false;
        }
      });

      this.last_ts = performance.now();
      this._fps_last_ts = this.last_ts;
      const loop = (now) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - this.last_ts) / 1000));
        this.last_ts = now;

        this.kinematics.step(dt);
        const snap = this.kinematics.obtener_snapshot();
        if (this.scene_3d && !this.scene_3d.paused) {
          this.scene_3d.renderFrame(snap, dt, now / 1000);
          this._fps_frames += 1;
          const elapsed_fps = now - this._fps_last_ts;
          if (elapsed_fps >= 500) {
            this._fps_actual = Math.round((this._fps_frames * 1000) / elapsed_fps);
            this._fps_frames = 0;
            this._fps_last_ts = now;
          }
          this._actualizar_hud(snap);
        }
        this.raf_id = requestAnimationFrame(loop);
      };
      this.raf_id = requestAnimationFrame(loop);
    } catch (_err) {
      if (this.fallback_el) this.fallback_el.hidden = false;
    }
  }

  montar_en_vista(vista) {
    this.vista_actual = vista || "control";
    const slot_id = SLOTS_POR_VISTA[this.vista_actual];
    if (!slot_id) {
      this.scene_3d?.setPaused(true);
      return;
    }

    const slot_el = document.getElementById(slot_id);
    if (!slot_el) {
      this.scene_3d?.setPaused(true);
      return;
    }

    if (this.stage_el.parentElement !== slot_el) {
      slot_el.appendChild(this.stage_el);
    }
    this.scene_3d?.setPaused(false);
    this._reajustar_tamano();
  }

  _reajustar_tamano() {
    this.scene_3d?.resize();
    requestAnimationFrame(() => this.scene_3d?.resize());
    setTimeout(() => this.scene_3d?.resize(), 70);
  }

  al_perder_wss() {
    if (!this._ultimo_fue_remoto) return;
    this._ultimo_fue_remoto = false;
    const stop_norm = normalizar_comando_directo({
      codigo: 9,
      comando: "DETENER",
      origen: "AWS WSS"
    });
    if (stop_norm) {
      stop_norm.etiqueta = "WSS desconectado · Paro";
      this.kinematics.aplicar_comando(stop_norm);
      this._actualizar_hud(this.kinematics.obtener_snapshot());
    }
  }

  detener_visual_cambio_vista() {
    if (!this.kinematics.obtener_snapshot().en_movimiento) return;
    const stop_norm = normalizar_comando_directo({
      codigo: 9,
      comando: "DETENER",
      origen: "LOCAL"
    });
    if (stop_norm) {
      stop_norm.etiqueta = "Cambio de pestaña · Detener";
      this.kinematics.aplicar_comando(stop_norm);
      this._actualizar_hud(this.kinematics.obtener_snapshot());
    }
  }

  _ya_procesado(norm, desde_wss = false) {
    if (!desde_wss && !String(norm.origen_raw || "").toUpperCase().includes("LOCAL")) {
      this._ultimo_rest_sin_id = { codigo: norm.codigo, at: Date.now() };
    }

    if (norm.id_historial !== null && norm.id_historial !== undefined) {
      const key = `hist:${norm.id_historial}`;
      if (this._hist_vistos.includes(key)) {
        return true;
      }
      this._hist_vistos.push(key);
      if (this._hist_vistos.length > 80) {
        this._hist_vistos.shift();
      }
      return false;
    }

    if (
      desde_wss &&
      this._ultimo_rest_sin_id &&
      this._ultimo_rest_sin_id.codigo === norm.codigo &&
      Date.now() - this._ultimo_rest_sin_id.at < 800
    ) {
      return true;
    }
    return false;
  }

  _aplicar_normalizado(norm, { desde_wss = false, emitir_broadcast = false } = {}) {
    if (!norm) return;
    if (!norm.es_estado_inicial && this._ya_procesado(norm, desde_wss)) {
      return;
    }

    if (!norm.es_estado_inicial) {
      this._ultimo_fue_remoto =
        desde_wss || (Boolean(norm.origen_raw) && !String(norm.origen_raw).toUpperCase().includes("LOCAL"));
    }

    const res = this.kinematics.aplicar_comando(norm);
    if (res.disparar_bocina) {
      this.sound_fx.playHorn();
    }
    this._actualizar_hud(this.kinematics.obtener_snapshot());

    if (emitir_broadcast && this._channel && !norm.es_estado_inicial) {
      try {
        this._channel.postMessage({
          codigo: norm.codigo,
          comando: norm.nombre,
          id_comando: norm.id_comando,
          origen: norm.origen_raw || norm.fuente?.etiqueta || "LOCAL",
          timestamp: norm.timestamp
        });
      } catch (_err) {
        // Ignora errores de BroadcastChannel cerrado
      }
    }
  }

  aplicar_movimiento({
    codigo = null,
    comando = "",
    id_comando = null,
    id_historial = null,
    origen = "",
    modo = "LOCAL",
    fecha_hora = null,
    es_estado_inicial = false
  } = {}) {
    const origen_eff = origen || (String(modo).toUpperCase() === "REMOTO" ? "WEB-CONTROL" : "LOCAL");
    const norm = normalizar_comando_directo({
      codigo,
      comando,
      id_comando,
      id_historial,
      origen: origen_eff,
      es_estado_inicial,
      timestamp: fecha_hora || new Date().toISOString()
    });
    this._aplicar_normalizado(norm, { desde_wss: false, emitir_broadcast: true });
  }

  procesar_evento_ws(payload) {
    if (!payload || typeof payload !== "object") return;
    if (payload.id_vehiculo !== undefined && payload.id_vehiculo !== null) {
      if (Number(payload.id_vehiculo) !== this.id_vehiculo) {
        return;
      }
    }

    const norm = normalizar_evento_ws(payload);
    if (!norm || norm.tipo !== "comando") return;

    // Ignorar eventos WSS obsoletos fuera de orden
    if (!norm.es_estado_inicial && !norm.es_demo_paso && norm.timestamp) {
      const ev_ms = new Date(norm.timestamp).getTime();
      if (Number.isFinite(ev_ms) && ev_ms > 0) {
        if (this._ultimo_wss_ms > 0 && ev_ms < this._ultimo_wss_ms - 1500) {
          return;
        }
        this._ultimo_wss_ms = Math.max(this._ultimo_wss_ms, ev_ms);
      }
    }

    this._aplicar_normalizado(norm, { desde_wss: true, emitir_broadcast: false });
  }

  _actualizar_hud(snap) {
    if (!snap) return;
    if (this.lbl_cmd) {
      this.lbl_cmd.textContent =
        snap.modo_activo === "DETENIDO"
          ? snap.ultimo_evento?.etiqueta || "En espera"
          : snap.ultimo_evento?.etiqueta || snap.modo_activo;
    }
    if (this.badge_src && snap.ultimo_evento?.fuente) {
      const f = snap.ultimo_evento.fuente;
      this.badge_src.className = `twin3d-src-badge src-${f.color || "local"}`;
      this.badge_src.textContent = f.etiqueta || "Listo";
    }
    if (this.chip_led) {
      this.chip_led.classList.toggle("is-on", Boolean(snap.ledOn));
      this.chip_led.innerHTML = `<i class="bi bi-lightbulb-fill" aria-hidden="true"></i> ${snap.ledOn ? "LED ON" : "LED OFF"}`;
    }
    if (this.chip_sound) {
      this.chip_sound.classList.toggle("is-on", Boolean(snap.soundOn));
      this.chip_sound.innerHTML = `<i class="bi ${snap.soundOn ? "bi-volume-up-fill" : "bi-volume-mute-fill"}" aria-hidden="true"></i> ${snap.soundOn ? "SONIDO" : "SILENCIO"}`;
    }
    if (this.chip_angles) {
      this.chip_angles.textContent = `${snap.rumbo_deg}° · Cab ${snap.cabina_deg}° · Brazo ${snap.armPercent}%`;
    }
    if (this.chip_est) {
      this.chip_est.textContent = this._fps_actual > 0 ? `Pose estimada · ${this._fps_actual} FPS` : "Pose estimada";
    }
  }

  destruir() {
    if (this.raf_id) {
      cancelAnimationFrame(this.raf_id);
      this.raf_id = null;
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("fullscreenchange", this._on_fullscreen_change);
    }
    this._channel?.close();
    this._channel = null;
    this.scene_3d?.dispose();
    this.scene_3d = null;
  }
}

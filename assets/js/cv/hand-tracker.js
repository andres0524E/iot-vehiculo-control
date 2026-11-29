/**
 * Módulo de Seguimiento de Manos con MediaPipe Tasks Vision y Trazado en Canvas (21 puntos por mano).
 */
import { cv_config as config } from "./cv-config.js";
import { resolver_lateralidad_usuario } from "./gesture-engine.js";

export const CONEXIONES_MANO = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]
];

export class HandTracker {
  constructor(camera_manager, callbacks = {}) {
    this.camera = camera_manager;
    this.on_resultados = callbacks.on_resultados || null;
    this.on_modelo_estado = callbacks.on_modelo_estado || null;

    this.hand_landmarker = null;
    this.cargando_modelo = false;
    this.modelo_listo = false;

    this.raf_id = null;
    this.ejecutando = false;
    this.ultimo_video_time = -1;
    this.ultimo_timestamp_ms = 0;

    this.intervalo_min_inferencia_ms = 28;
    this.ultima_inferencia_ms = 0;
    this.fps_actual = 0;
  }

  async inicializar_modelo() {
    if (this.modelo_listo && this.hand_landmarker) return true;
    if (this.cargando_modelo) return false;

    this.cargando_modelo = true;
    this.on_modelo_estado?.("loading", `Cargando MediaPipe v${config.mediapipe.version}...`);

    try {
      const vision_module = await import(
        `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${config.mediapipe.version}/vision_bundle.mjs`
      );
      const { FilesetResolver, HandLandmarker } = vision_module;

      const vision = await FilesetResolver.forVisionTasks(config.mediapipe.wasm_base_url);

      try {
        this.hand_landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: config.mediapipe.model_asset_path,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: config.mediapipe.num_hands,
          minHandDetectionConfidence: config.mediapipe.min_hand_detection_confidence,
          minHandPresenceConfidence: config.mediapipe.min_hand_presence_confidence,
          minTrackingConfidence: config.mediapipe.min_tracking_confidence
        });
      } catch (_gpu_err) {
        this.hand_landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: config.mediapipe.model_asset_path,
            delegate: "CPU"
          },
          runningMode: "VIDEO",
          numHands: config.mediapipe.num_hands,
          minHandDetectionConfidence: config.mediapipe.min_hand_detection_confidence,
          minHandPresenceConfidence: config.mediapipe.min_hand_presence_confidence,
          minTrackingConfidence: config.mediapipe.min_tracking_confidence
        });
      }

      this.modelo_listo = true;
      this.cargando_modelo = false;
      this.on_modelo_estado?.("ready", `MediaPipe HandLandmarker listo (2 manos · 21 pts)`);
      return true;
    } catch (error) {
      this.cargando_modelo = false;
      this.modelo_listo = false;
      const msg = error?.message || "No se pudo cargar el modelo MediaPipe HandLandmarker";
      this.on_modelo_estado?.("error", msg);
      throw new Error(msg);
    }
  }

  iniciar_bucle() {
    if (this.ejecutando) return;
    this.ejecutando = true;
    this.ultimo_video_time = -1;
    const loop = () => {
      if (!this.ejecutando) return;
      this._procesar_fotograma();
      this.raf_id = window.requestAnimationFrame(loop);
    };
    this.raf_id = window.requestAnimationFrame(loop);
  }

  detener_bucle() {
    this.ejecutando = false;
    if (this.raf_id !== null) {
      window.cancelAnimationFrame(this.raf_id);
      this.raf_id = null;
    }
    this.ultimo_video_time = -1;
    this.limpiar_canvas();
  }

  _procesar_fotograma() {
    const video = this.camera?.video;
    if (!this.camera?.activa || !video || video.readyState < 2 || !this.hand_landmarker) {
      return;
    }

    if (video.currentTime === this.ultimo_video_time) {
      return;
    }

    const ahora = performance.now();
    if (ahora - this.ultima_inferencia_ms < this.intervalo_min_inferencia_ms) {
      return;
    }

    const ts_monotonico = Math.max(ahora, this.ultimo_timestamp_ms + 1);
    const dt = ts_monotonico - this.ultima_inferencia_ms;
    if (dt > 0 && dt < 1000) {
      this.fps_actual = Math.round(1000 / dt);
    }

    this.ultimo_video_time = video.currentTime;
    this.ultimo_timestamp_ms = ts_monotonico;
    this.ultima_inferencia_ms = ts_monotonico;

    this.camera.sincronizar_dimensiones_canvas();

    let deteccion = null;
    try {
      deteccion = this.hand_landmarker.detectForVideo(video, ts_monotonico);
    } catch (_err) {
      return;
    }

    const manos_normalizadas = this._normalizar_deteccion(deteccion);
    this.dibujar_manos(manos_normalizadas);
    this.on_resultados?.(manos_normalizadas, this.fps_actual);
  }

  _normalizar_deteccion(deteccion) {
    const lista_landmarks = deteccion?.landmarks || [];
    const lista_handedness = deteccion?.handednesses || deteccion?.handedness || [];
    const espejo = Boolean(this.camera?.espejo ?? true);

    const manos = [];
    for (let i = 0; i < lista_landmarks.length; i++) {
      const pts_crudos = lista_landmarks[i];
      if (!Array.isArray(pts_crudos) || pts_crudos.length < 21) continue;

      const pts_vista = pts_crudos.map((p) => ({
        x: espejo ? 1 - Number(p.x) : Number(p.x),
        y: Number(p.y),
        z: Number(p.z || 0)
      }));

      const cat = lista_handedness[i]?.[0] || {};
      const nombre_cat = cat.categoryName || cat.displayName || "";
      const score_mp = Number(cat.score || 0);
      const x_prom = pts_vista.reduce((acc, p) => acc + p.x, 0) / pts_vista.length;

      const rol_mano = resolver_lateralidad_usuario(nombre_cat, espejo, x_prom);

      manos.push({
        indice_mano: i,
        rol_mano,
        etiqueta_mano: rol_mano === "Left" ? "Mano Izquierda" : "Mano Derecha",
        score_lateralidad: Number(score_mp.toFixed(2)),
        landmarks: pts_vista
      });
    }

    if (manos.length === 2 && manos[0].rol_mano === manos[1].rol_mano) {
      const x0 = manos[0].landmarks[0].x;
      const x1 = manos[1].landmarks[0].x;
      if (Math.abs(x0 - x1) > 0.08) {
        const idx_izq = x0 <= x1 ? 0 : 1;
        const idx_der = idx_izq === 0 ? 1 : 0;
        manos[idx_izq].rol_mano = "Left";
        manos[idx_izq].etiqueta_mano = "Mano Izquierda";
        manos[idx_der].rol_mano = "Right";
        manos[idx_der].etiqueta_mano = "Mano Derecha";
      }
    }

    return manos;
  }

  limpiar_canvas() {
    const canvas = this.camera?.canvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  }

  dibujar_manos(manos = []) {
    const canvas = this.camera?.canvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width || 640;
    const h = canvas.height || 480;
    ctx.clearRect(0, 0, w, h);

    if (!Array.isArray(manos) || manos.length === 0) return;

    for (const mano of manos) {
      const pts = mano.landmarks;
      if (!Array.isArray(pts) || pts.length < 21) continue;

      const es_izq = mano.rol_mano === "Left";
      const color_hueso = es_izq ? "#ffd873" : "#63e6be";
      const color_nodo = es_izq ? "#e89b14" : "#20c997";

      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = color_hueso;
      ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
      ctx.shadowBlur = 4;

      for (const [a, b] of CONEXIONES_MANO) {
        const pa = pts[a];
        const pb = pts[b];
        if (!pa || !pb) continue;
        ctx.beginPath();
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
        ctx.stroke();
      }

      const p0 = pts[0];
      const p9 = pts[9];
      if (p0 && p9) {
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(p0.x * w, p0.y * h);
        ctx.lineTo(p9.x * w, p9.y * h);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (!es_izq && pts[4] && pts[8]) {
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffc233";
        ctx.beginPath();
        ctx.moveTo(pts[4].x * w, pts[4].y * h);
        ctx.lineTo(pts[8].x * w, pts[8].y * h);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      for (let idx = 0; idx < 21; idx++) {
        const p = pts[idx];
        const x = p.x * w;
        const y = p.y * h;
        const es_clave = idx === 0 || idx === 4 || idx === 8 || idx === 9;

        ctx.beginPath();
        ctx.arc(x, y, es_clave ? 6 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = es_clave ? "#ffffff" : color_nodo;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#191a1f";
        ctx.stroke();

        ctx.font = "bold 10px ui-monospace, Consolas, monospace";
        ctx.fillStyle = "#fff3cd";
        ctx.fillText(String(idx), x + 6, y - 4);
      }

      if (p0) {
        const tag = `${es_izq ? "IZQ (Mover)" : "DER (Acciones)"}`;
        ctx.font = "bold 12px system-ui, sans-serif";
        const tw = ctx.measureText(tag).width + 14;
        const tx = Math.max(8, Math.min(w - tw - 8, p0.x * w - tw / 2));
        const ty = Math.min(h - 26, p0.y * h + 14);

        ctx.fillStyle = "rgba(25, 26, 31, 0.88)";
        ctx.strokeStyle = color_hueso;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(tx, ty, tw, 22, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = color_hueso;
        ctx.fillText(tag, tx + 7, ty + 15);
      }

      ctx.restore();
    }
  }
}

/**
 * Gestor de Captura de Audio del Micrófono (Práctica 5.3 · IA para IoT).
 * - Solicita getUserMedia({ audio: true }) desde clic explícito en HTTPS o localhost.
 * - Selecciona MIME compatible mediante MediaRecorder.isTypeSupported().
 * - Limita duración a 8 s y tamaño a 2 MB; libera pistas y AudioContext al finalizar o cancelar.
 */
import { config } from "./config.js";

const CANDIDATOS_MIME = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg"
];

export class AudioManager {
  constructor(callbacks = {}) {
    this.on_estado_audio = callbacks.on_estado_audio || null;
    this.on_nivel_onda = callbacks.on_nivel_onda || null;
    this.on_grabacion_completa = callbacks.on_grabacion_completa || null;
    this.on_error = callbacks.on_error || null;
    this.on_log = callbacks.on_log || null;

    this.max_duracion_ms = (Number(config.audio.max_duracion_s) || 8) * 1000;
    this.max_bytes = Number(config.audio.max_bytes) || 2 * 1024 * 1024;

    this.stream = null;
    this.media_recorder = null;
    this.audio_context = null;
    this.analyser = null;
    this.raf_id = null;
    this.timer_limite = null;
    this.timer_progreso = null;

    this.chunks = [];
    this.grabando = false;
    this.cancelada = false;
    this.inicio_ms = 0;
    this.mime_seleccionado = "audio/webm";
  }

  diagnosticar_soporte() {
    const es_localhost =
      typeof window !== "undefined" &&
      ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    const contexto_seguro = typeof window !== "undefined" ? Boolean(window.isSecureContext || es_localhost) : false;
    const soporta_mic = Boolean(
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof MediaRecorder !== "undefined"
    );
    return { contexto_seguro, soporta_mic };
  }

  seleccionar_mime_compatible() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    for (const mime of CANDIDATOS_MIME) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return "";
  }

  async iniciar_grabacion() {
    if (this.grabando) return;
    const diag = this.diagnosticar_soporte();

    if (!diag.contexto_seguro) {
      const msg = "El micrófono requiere contexto seguro HTTPS (GitHub Pages / Vercel) o localhost.";
      this.on_estado_audio?.("offline", "Requiere HTTPS");
      this.on_error?.(msg);
      throw new Error(msg);
    }

    if (!diag.soporta_mic) {
      const msg = "Este navegador no soporta MediaRecorder/micrófono. Usa la entrada de texto de prueba.";
      this.on_estado_audio?.("warning", "Sin micrófono (usa texto)");
      this.on_error?.(msg);
      throw new Error(msg);
    }

    this.on_estado_audio?.("connecting", "Solicitando micrófono...");

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (err) {
      const denegado = err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError";
      const msg = denegado
        ? "Permiso de micrófono denegado. Habilítalo en el navegador o usa la entrada de texto de prueba."
        : `No se pudo abrir el micrófono (${err?.message || "dispositivo no disponible"}).`;
      this.on_estado_audio?.("offline", denegado ? "Permiso denegado" : "Sin micrófono");
      this.on_log?.("WARN", msg);
      this.on_error?.(msg);
      throw new Error(msg);
    }

    const mime = this.seleccionar_mime_compatible();
    this.mime_seleccionado = mime || "audio/webm";
    this.chunks = [];
    this.cancelada = false;
    this.grabando = true;
    this.inicio_ms = performance.now();

    try {
      this.media_recorder = mime
        ? new MediaRecorder(this.stream, { mimeType: mime, audioBitsPerSecond: 48000 })
        : new MediaRecorder(this.stream);
    } catch (_err) {
      this.media_recorder = new MediaRecorder(this.stream);
      this.mime_seleccionado = this.media_recorder.mimeType || "audio/webm";
    }

    this.media_recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.media_recorder.onstop = () => {
      const fue_cancelada = this.cancelada;
      const duracion_s = Math.max(0.1, (performance.now() - this.inicio_ms) / 1000);
      const mime_real = this.media_recorder?.mimeType || this.mime_seleccionado || "audio/webm";
      const blob = new Blob(this.chunks, { type: mime_real });

      this.liberar_recursos();

      if (fue_cancelada) {
        this.on_estado_audio?.("online", "Grabación cancelada");
        this.on_log?.("INFO", "Grabación de voz cancelada por el usuario.");
        return;
      }

      if (blob.size <= 0) {
        const msg_vacio = "Audio vacío detectado. Presiona Grabar, habla claro y pulsa Finalizar.";
        this.on_estado_audio?.("warning", "Audio vacío");
        this.on_error?.(msg_vacio);
        return;
      }

      if (blob.size > this.max_bytes) {
        const msg_peso = "El audio supera el límite de 2 MB. Habla más breve (máx 8 s).";
        this.on_estado_audio?.("warning", "Supera 2 MB");
        this.on_error?.(msg_peso);
        return;
      }

      this.on_estado_audio?.("online", "Micrófono listo");
      this.on_grabacion_completa?.({
        blob,
        mime_type: mime_real,
        duracion_s: Number(duracion_s.toFixed(2)),
        bytes: blob.size
      });
    };

    this._iniciar_visualizador_onda(this.stream);
    this.media_recorder.start(150);
    this.on_estado_audio?.("online", "Grabando (0.0 s / 8.0 s)");
    this.on_log?.("VOZ", `Grabación iniciada (${this.mime_seleccionado}, máx ${config.audio.max_duracion_s} s).`);

    this.timer_progreso = setInterval(() => {
      if (!this.grabando) return;
      const transcurrido_s = Math.min(
        config.audio.max_duracion_s,
        (performance.now() - this.inicio_ms) / 1000
      );
      this.on_estado_audio?.("online", `Grabando (${transcurrido_s.toFixed(1)} s / ${config.audio.max_duracion_s}.0 s)`);
    }, 200);

    this.timer_limite = setTimeout(() => {
      if (this.grabando) {
        this.on_log?.("VOZ", "Límite máximo de 8 s alcanzado; finalizando grabación.");
        this.finalizar_grabacion();
      }
    }, this.max_duracion_ms);
  }

  finalizar_grabacion() {
    if (!this.grabando || !this.media_recorder) return;
    this.cancelada = false;
    try {
      if (this.media_recorder.state !== "inactive") {
        this.media_recorder.stop();
      } else {
        this.liberar_recursos();
      }
    } catch (_err) {
      this.liberar_recursos();
    }
  }

  cancelar_grabacion() {
    this.cancelada = true;
    if (this.media_recorder && this.media_recorder.state !== "inactive") {
      try {
        this.media_recorder.stop();
        return;
      } catch (_err) {}
    }
    this.liberar_recursos();
    this.on_estado_audio?.("online", "Grabación cancelada");
  }

  _iniciar_visualizador_onda(stream) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.audio_context = new AudioCtx();
      const source = this.audio_context.createMediaStreamSource(stream);
      this.analyser = this.audio_context.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);

      const data_array = new Uint8Array(this.analyser.frequencyBinCount);
      const tick = () => {
        if (!this.grabando || !this.analyser) return;
        this.analyser.getByteTimeDomainData(data_array);
        this.on_nivel_onda?.(data_array);
        this.raf_id = requestAnimationFrame(tick);
      };
      this.raf_id = requestAnimationFrame(tick);
    } catch (_err) {
      // Visualizador opcional; si falla no impide grabar
    }
  }

  liberar_recursos() {
    this.grabando = false;
    if (this.timer_limite) {
      clearTimeout(this.timer_limite);
      this.timer_limite = null;
    }
    if (this.timer_progreso) {
      clearInterval(this.timer_progreso);
      this.timer_progreso = null;
    }
    if (this.raf_id) {
      cancelAnimationFrame(this.raf_id);
      this.raf_id = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (_err) {}
      });
      this.stream = null;
    }
    if (this.audio_context) {
      try {
        this.audio_context.close();
      } catch (_err) {}
      this.audio_context = null;
    }
    this.analyser = null;
    this.media_recorder = null;
    this.chunks = [];
    this.on_nivel_onda?.(null);
  }
}

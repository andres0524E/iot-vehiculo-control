/**
 * Módulo de Captura de Video (Puntos 4.2, 4.3, 4.5, 10.5).
 *
 * Responsabilidad única:
 * - Solicitar acceso a la cámara mediante navigator.mediaDevices.getUserMedia({ video: true, audio: false }).
 * - Vincular el MediaStream al elemento <video>, esperar metadatos y sincronizar dimensiones con <canvas>.
 * - Detener y liberar todos los MediaStreamTracks al cerrar la cámara o cambiar de estado.
 */
export class CameraManager {
  constructor(video_el, canvas_el, on_estado_cambio = null) {
    this.video = video_el;
    this.canvas = canvas_el;
    this.on_estado_cambio = on_estado_cambio;
    this.stream = null;
    this.activa = false;
    this.espejo = true;
  }

  async iniciar() {
    if (this.activa && this.stream) {
      return true;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      const err = new Error(
        "El navegador no soporta navigator.mediaDevices.getUserMedia o requiere contexto seguro (HTTPS / localhost)."
      );
      this.on_estado_cambio?.("error", err.message);
      throw err;
    }

    this.on_estado_cambio?.("loading", "Solicitando permiso de cámara...");

    try {
      const constraints = {
        video: {
          facingMode: "user",
          width: { ideal: 960 },
          height: { ideal: 540 }
        },
        audio: false
      };

      try {
        this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (_err_ideal) {
        // Respaldo exacto requerido por punto 4.2 si la cámara rechaza resoluciones ideales
        this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      this.video.srcObject = this.stream;
      this.video.playsInline = true;
      this.video.muted = true;

      await new Promise((resolve, reject) => {
        const on_loaded = () => {
          this.video.removeEventListener("loadedmetadata", on_loaded);
          resolve();
        };
        const on_error = (e) => {
          this.video.removeEventListener("error", on_error);
          reject(new Error(e?.message || "Error al cargar metadatos de video"));
        };
        if (this.video.readyState >= 1) {
          resolve();
        } else {
          this.video.addEventListener("loadedmetadata", on_loaded, { once: true });
          this.video.addEventListener("error", on_error, { once: true });
        }
      });

      await this.video.play();
      this.sincronizar_dimensiones_canvas();
      this.activa = true;
      this.on_estado_cambio?.(
        "active",
        `Cámara activa (${this.video.videoWidth || 640}×${this.video.videoHeight || 480})`
      );
      return true;
    } catch (error) {
      this.detener(false);
      let mensaje = "No se pudo acceder a la cámara.";
      if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
        mensaje = "Permiso de cámara denegado por el usuario.";
      } else if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
        mensaje = "No se encontró ninguna cámara conectada.";
      } else if (error.name === "NotReadableError" || error.name === "TrackStartError") {
        mensaje = "La cámara está siendo ocupada por otra aplicación.";
      } else if (error.message) {
        mensaje = error.message;
      }
      this.on_estado_cambio?.("error", mensaje);
      throw new Error(mensaje);
    }
  }

  sincronizar_dimensiones_canvas() {
    if (!this.canvas || !this.video) return;
    const w = this.video.videoWidth || 640;
    const h = this.video.videoHeight || 480;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  establecer_espejo(espejo) {
    this.espejo = Boolean(espejo);
    if (this.video) {
      this.video.classList.toggle("is-mirrored", this.espejo);
    }
  }

  detener(notificar = true) {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch (_e) {
          // continúa liberando tracks
        }
      }
      this.stream = null;
    }
    if (this.video) {
      try {
        this.video.pause();
      } catch (_e) {}
      this.video.srcObject = null;
    }
    this.activa = false;
    if (this.canvas) {
      const ctx = this.canvas.getContext("2d");
      ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    if (notificar) {
      this.on_estado_cambio?.("stopped", "Cámara cerrada");
    }
  }
}

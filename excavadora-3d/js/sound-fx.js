/**
 * Sintetizador Web Audio ligero (cero archivos de audio) para el claxon del gemelo 3D.
 */
export class SoundFx {
  constructor() {
    this.ctx = null;
    this.habilitado = false;
  }

  establecer_habilitado(activo) {
    this.habilitado = Boolean(activo);
    if (this.habilitado) {
      this._despertar();
    }
  }

  _despertar() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    } catch (_err) {
      this.ctx = null;
    }
  }

  playHorn() {
    if (!this.habilitado) return;
    try {
      this._despertar();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      gain.connect(this.ctx.destination);

      for (const freq of [392, 493.88]) {
        const osc = this.ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, now);
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + 0.38);
      }
    } catch (_err) {
      // Navegador bloqueó audio automático
    }
  }
}

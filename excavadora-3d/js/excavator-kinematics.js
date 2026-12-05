/**
 * Motor cinemático determinista del Gemelo Digital 3D.
 * Controla chasis (orugas), torreta (cabina), brazo de 3 eslabones, giros discretos y auxiliares.
 */
import { twin_config } from "./twin-config.js";

const CFG = twin_config.cinematica;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function ease_in_out_cubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function calcular_angulos_brazo(arm_progress) {
  const p = clamp(arm_progress, 0, 1);
  // Curva por tramos verificada para mantener dientes del cucharón por encima de y = 0.08
  if (p <= 0.48) {
    const t = p / 0.48;
    return {
      boomAngle: lerp(0.22, -0.14, t),
      stickAngle: lerp(-0.42, -0.08, t),
      bucketAngle: lerp(-0.22, 0.30, t)
    };
  }
  const t = (p - 0.48) / 0.52;
  return {
    boomAngle: lerp(-0.14, -0.52, t),
    stickAngle: lerp(-0.08, 0.28, t),
    bucketAngle: lerp(0.30, 0.78, t)
  };
}

const DEMO_LOCAL_PASOS = [
  { codigo: 1, etiqueta: "Avanzar", duracion_s: 1.0 },
  { codigo: 3, etiqueta: "Cabina Izquierda", duracion_s: 0.9 },
  { codigo: 5, etiqueta: "Bajar Brazo", duracion_s: 0.9 },
  { codigo: 6, etiqueta: "Subir Brazo", duracion_s: 1.0 },
  { codigo: 4, etiqueta: "Cabina Derecha", duracion_s: 0.9 },
  { codigo: 15, etiqueta: "Vuelta 360°", duracion_s: CFG.turn_360_duration_s },
  { codigo: 9, etiqueta: "Detener", duracion_s: 0.2 }
];

export class ExcavatorKinematics {
  constructor() {
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.linearVel = 0;
    this.angularVel = 0;
    this.trackSpeedL = 0;
    this.trackSpeedR = 0;
    this.trackPhaseL = 0;
    this.trackPhaseR = 0;

    this.turretYaw = 0;
    this.turretVel = 0;

    this.armProgress = 0.48;
    this.armVel = 0;

    this.ledOn = true;
    this.soundOn = true;
    this.hornPulse = 0;

    this.pitchSpring = 0;
    this.rollSpring = 0;

    this.modo_activo = "DETENIDO";
    this.giro_discreto = null;
    this.demo_local = null;

    this.ultimo_evento = {
      codigo: 9,
      nombre: "DETENER",
      etiqueta: "En espera",
      fuente: { id: "local3d", etiqueta: "Listo", color: "local" },
      timestamp: new Date().toISOString()
    };
  }

  reiniciar_posicion() {
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.linearVel = 0;
    this.angularVel = 0;
    this.trackSpeedL = 0;
    this.trackSpeedR = 0;
    this.turretYaw = 0;
    this.turretVel = 0;
    this.armProgress = 0.48;
    this.armVel = 0;
    this.pitchSpring = 0;
    this.rollSpring = 0;
    this.hornPulse = 0;
    this.giro_discreto = null;
    this.demo_local = null;
    this.modo_activo = "DETENIDO";
    this.ultimo_evento = {
      codigo: 9,
      nombre: "DETENER",
      etiqueta: "Posición reiniciada",
      fuente: { id: "local3d", etiqueta: "Vista 3D", color: "local" },
      timestamp: new Date().toISOString()
    };
  }

  _detener_vectores_movimiento() {
    this.linearVel = 0;
    this.angularVel = 0;
    this.trackSpeedL = 0;
    this.trackSpeedR = 0;
    this.turretVel = 0;
    this.armVel = 0;
    this.giro_discreto = null;
    this.modo_activo = "DETENIDO";
  }

  _activar_modo_codigo(codigo) {
    this._detener_vectores_movimiento();

    switch (Number(codigo)) {
      case 1: // AVANZAR
        this.modo_activo = "AVANZAR";
        this.linearVel = CFG.linear_speed;
        this.trackSpeedL = CFG.linear_speed;
        this.trackSpeedR = CFG.linear_speed;
        break;
      case 2: // RETROCEDER
        this.modo_activo = "RETROCEDER";
        this.linearVel = -CFG.linear_speed;
        this.trackSpeedL = -CFG.linear_speed;
        this.trackSpeedR = -CFG.linear_speed;
        break;
      case 8: // GIRAR_IZQUIERDA (+yaw = izquierda)
        this.modo_activo = "GIRAR_IZQUIERDA";
        this.angularVel = CFG.turn_speed_rad;
        this.trackSpeedL = -CFG.linear_speed * 0.72;
        this.trackSpeedR = CFG.linear_speed * 0.72;
        break;
      case 7: // GIRAR_DERECHA (-yaw = derecha)
        this.modo_activo = "GIRAR_DERECHA";
        this.angularVel = -CFG.turn_speed_rad;
        this.trackSpeedL = CFG.linear_speed * 0.72;
        this.trackSpeedR = -CFG.linear_speed * 0.72;
        break;
      case 3: // GIRAR_PALANCA_IZQUIERDA
        this.modo_activo = "PALANCA_IZQUIERDA";
        this.turretVel = CFG.turret_speed_rad;
        break;
      case 4: // GIRAR_PALANCA_DERECHA
        this.modo_activo = "PALANCA_DERECHA";
        this.turretVel = -CFG.turret_speed_rad;
        break;
      case 6: // SUBIR_BRAZO
        this.modo_activo = "SUBIR_BRAZO";
        this.armVel = CFG.arm_speed;
        break;
      case 5: // BAJAR_BRAZO
        this.modo_activo = "BAJAR_BRAZO";
        this.armVel = -CFG.arm_speed;
        break;
      case 13: // giro 90 izq
        this.modo_activo = "GIRO_90_IZQ";
        this.giro_discreto = {
          inicio_yaw: this.yaw,
          delta_rad: Math.PI / 2,
          elapsed_s: 0,
          duracion_s: CFG.turn_90_duration_s
        };
        break;
      case 14: // giro 90 der
        this.modo_activo = "GIRO_90_DER";
        this.giro_discreto = {
          inicio_yaw: this.yaw,
          delta_rad: -Math.PI / 2,
          elapsed_s: 0,
          duracion_s: CFG.turn_90_duration_s
        };
        break;
      case 15: // vuelta 360
        this.modo_activo = "VUELTA_360";
        this.giro_discreto = {
          inicio_yaw: this.yaw,
          delta_rad: Math.PI * 2,
          elapsed_s: 0,
          duracion_s: CFG.turn_360_duration_s
        };
        break;
      case 9:
      default:
        this.modo_activo = "DETENIDO";
        break;
    }
  }

  aplicar_comando(cmd_norm) {
    if (!cmd_norm) return { disparar_bocina: false };
    const cod = Number(cmd_norm.codigo);

    this.ultimo_evento = {
      codigo: cod,
      nombre: cmd_norm.nombre || "",
      etiqueta: cmd_norm.etiqueta || cmd_norm.nombre || "",
      fuente: cmd_norm.fuente || { id: "remoto", etiqueta: "AWS", color: "remoto" },
      timestamp: cmd_norm.timestamp || new Date().toISOString()
    };

    // El estado inicial de RDS sincroniza la etiqueta sin arrancar orugas ni alternar LEDs
    if (cmd_norm.es_estado_inicial) {
      return { disparar_bocina: false };
    }

    if (cod === 11) {
      this.ledOn = !this.ledOn;
      return { disparar_bocina: false };
    }

    if (cod === 10) {
      this.soundOn = !this.soundOn;
      this.hornPulse = 1;
      return { disparar_bocina: this.soundOn };
    }

    if (cod === 12) {
      this.demo_local = {
        indice: 0,
        elapsed_paso: 0,
        pasos: DEMO_LOCAL_PASOS
      };
      this._activar_modo_codigo(DEMO_LOCAL_PASOS[0].codigo);
      return { disparar_bocina: false };
    }

    // Cualquier comando explícito que no venga de la secuencia local cancela demo local
    if (!cmd_norm.es_demo_local) {
      this.demo_local = null;
    }

    this._activar_modo_codigo(cod);
    return { disparar_bocina: false };
  }

  step(raw_dt) {
    const dt = clamp(Number(raw_dt) || 0, 0, 0.05);
    if (dt <= 0) return;

    // Decaimiento del pulso visual de sonido
    if (this.hornPulse > 0) {
      this.hornPulse = Math.max(0, this.hornPulse - dt / CFG.horn_pulse_duration_s);
    }

    // Secuencia demo local (cuando el usuario activa DEMO sin servidor)
    if (this.demo_local) {
      this.demo_local.elapsed_paso += dt;
      const paso_actual = this.demo_local.pasos[this.demo_local.indice];
      if (!paso_actual || this.demo_local.elapsed_paso >= paso_actual.duracion_s) {
        this.demo_local.indice += 1;
        this.demo_local.elapsed_paso = 0;
        if (this.demo_local.indice >= this.demo_local.pasos.length) {
          this.demo_local = null;
          this._detener_vectores_movimiento();
        } else {
          const siguiente = this.demo_local.pasos[this.demo_local.indice];
          this._activar_modo_codigo(siguiente.codigo);
          this.ultimo_evento = {
            ...this.ultimo_evento,
            codigo: siguiente.codigo,
            etiqueta: `Demo: ${siguiente.etiqueta}`,
            fuente: { id: "demo", etiqueta: "Demo 3D", color: "demo" }
          };
        }
      }
    }

    // Giros discretos exactos (90° izquierda, 90° derecha, 360°)
    if (this.giro_discreto) {
      const g = this.giro_discreto;
      const t_prev = clamp(g.elapsed_s / g.duracion_s, 0, 1);
      g.elapsed_s += dt;
      const t_next = clamp(g.elapsed_s / g.duracion_s, 0, 1);

      const e_prev = ease_in_out_cubic(t_prev);
      const e_next = ease_in_out_cubic(t_next);
      this.yaw = g.inicio_yaw + g.delta_rad * e_next;

      const delta_e = e_next - e_prev;
      const dir = g.delta_rad >= 0 ? 1 : -1;
      const velocidad_inst = (delta_e * Math.abs(g.delta_rad)) / dt;
      this.trackSpeedL = -dir * velocidad_inst * 0.65;
      this.trackSpeedR = dir * velocidad_inst * 0.65;

      if (t_next >= 1) {
        this.yaw = g.inicio_yaw + g.delta_rad;
        this._detener_vectores_movimiento();
      }
    } else {
      // Movimiento continuo del chasis
      this.yaw += this.angularVel * dt;
      if (this.linearVel !== 0) {
        const nx = this.x + Math.sin(this.yaw) * this.linearVel * dt;
        const nz = this.z + Math.cos(this.yaw) * this.linearVel * dt;
        const dist = Math.hypot(nx, nz);
        if (dist <= CFG.arena_radius) {
          this.x = nx;
          this.z = nz;
        } else if (dist > 0) {
          const scale = CFG.arena_radius / dist;
          this.x = nx * scale;
          this.z = nz * scale;
        }
      }
    }

    // Avance de fase en orugas izquierda y derecha
    this.trackPhaseL += this.trackSpeedL * dt;
    this.trackPhaseR += this.trackSpeedR * dt;

    // Rotación independiente de torreta/cabina
    if (this.turretVel !== 0) {
      this.turretYaw += this.turretVel * dt;
    }

    // Articulación del brazo (con tope físico seguro en [0, 1])
    if (this.armVel !== 0) {
      this.armProgress = clamp(this.armProgress + this.armVel * dt, 0, 1);
    }

    // Micro-inclinación dinámica de suspensión
    const target_pitch = this.linearVel * -0.015 + this.armVel * -0.025;
    const target_roll = this.angularVel * 0.018 + this.turretVel * 0.012;
    this.pitchSpring = lerp(this.pitchSpring, target_pitch, Math.min(1, dt * 8));
    this.rollSpring = lerp(this.rollSpring, target_roll, Math.min(1, dt * 8));
  }

  obtener_snapshot() {
    const angulos = calcular_angulos_brazo(this.armProgress);
    const rumbo_deg = (((this.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const cabina_deg = (((this.turretYaw * 180) / Math.PI) % 360 + 360) % 360;

    return {
      x: this.x,
      z: this.z,
      yaw: this.yaw,
      rumbo_deg: Math.round(rumbo_deg),
      turretYaw: this.turretYaw,
      cabina_deg: Math.round(cabina_deg),
      armProgress: this.armProgress,
      armPercent: Math.round(this.armProgress * 100),
      boomAngle: angulos.boomAngle,
      stickAngle: angulos.stickAngle,
      bucketAngle: angulos.bucketAngle,
      linearVel: this.linearVel,
      angularVel: this.angularVel,
      trackSpeedL: this.trackSpeedL,
      trackSpeedR: this.trackSpeedR,
      trackPhaseL: this.trackPhaseL,
      trackPhaseR: this.trackPhaseR,
      turretVel: this.turretVel,
      armVel: this.armVel,
      pitchSpring: this.pitchSpring,
      rollSpring: this.rollSpring,
      ledOn: this.ledOn,
      soundOn: this.soundOn,
      hornPulse: this.hornPulse,
      modo_activo: this.modo_activo,
      en_movimiento:
        Math.abs(this.trackSpeedL) > 0.01 ||
        Math.abs(this.trackSpeedR) > 0.01 ||
        Math.abs(this.turretVel) > 0.01 ||
        Math.abs(this.armVel) > 0.01 ||
        Boolean(this.giro_discreto),
      ultimo_evento: this.ultimo_evento
    };
  }
}

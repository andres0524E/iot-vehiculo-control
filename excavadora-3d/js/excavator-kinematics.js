/**
 * Motor cinemático determinista del Gemelo Digital 3D (modo exhibición en su lugar).
 * La excavadora permanece centrada (x = 0, z = 0) sobre la plataforma rodante y ejecuta
 * animaciones expresivas e inconfundibles para los 15 comandos del catálogo.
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

function calcular_angulos_brazo(arm_progress, flex_pulse = 0) {
  const p = clamp(arm_progress, 0, 1);
  let boomAngle;
  let stickAngle;
  let bucketAngle;

  if (p <= 0.45) {
    const t = p / 0.45;
    boomAngle = lerp(0.22, -0.14, t);
    stickAngle = lerp(-0.42, -0.08, t);
    bucketAngle = lerp(-0.22, 0.30, t);
  } else {
    const t = (p - 0.45) / 0.55;
    boomAngle = lerp(-0.14, -0.52, t);
    stickAngle = lerp(-0.08, 0.28, t);
    bucketAngle = lerp(0.30, 0.78, t);
  }

  // Pulso hidráulico visible si ya estaba en el tope y se vuelve a pedir subir/bajar
  if (flex_pulse !== 0) {
    boomAngle += flex_pulse * 0.06;
    stickAngle -= flex_pulse * 0.08;
    bucketAngle -= flex_pulse * 0.10;
  }

  return { boomAngle, stickAngle, bucketAngle };
}

const DEMO_LOCAL_PASOS = [
  { codigo: 1, etiqueta: "Avanzar", duracion_s: 1.1 },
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
    this.groundScroll = 0;

    this.turretYaw = 0;
    this.turretVel = 0;

    this.armProgress = 0.45;
    this.armVel = 0;
    this.armPulseTimer = 0;
    this.armPulseDir = 0;

    this.ledOn = true;
    this.soundOn = true;
    this.hornPulse = 0;

    this.directionGlow = 0;
    this.spinGlow = 0;
    this.turretGlow = 0;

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
    this.groundScroll = 0;
    this.turretYaw = 0;
    this.turretVel = 0;
    this.armProgress = 0.45;
    this.armVel = 0;
    this.armPulseTimer = 0;
    this.armPulseDir = 0;
    this.pitchSpring = 0;
    this.rollSpring = 0;
    this.hornPulse = 0;
    this.directionGlow = 0;
    this.spinGlow = 0;
    this.turretGlow = 0;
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
    this.directionGlow = 0;
    this.spinGlow = 0;
    this.turretGlow = 0;
    this.giro_discreto = null;
    this.modo_activo = "DETENIDO";
  }

  _activar_modo_codigo(codigo) {
    this._detener_vectores_movimiento();

    switch (Number(codigo)) {
      case 1: // AVANZAR (en su lugar con cinta/orugas hacia adelante)
        this.modo_activo = "AVANZAR";
        this.linearVel = CFG.linear_speed;
        this.trackSpeedL = CFG.linear_speed;
        this.trackSpeedR = CFG.linear_speed;
        this.directionGlow = 1;
        break;
      case 2: // RETROCEDER (en su lugar con cinta/orugas en reversa)
        this.modo_activo = "RETROCEDER";
        this.linearVel = -CFG.linear_speed;
        this.trackSpeedL = -CFG.linear_speed;
        this.trackSpeedR = -CFG.linear_speed;
        this.directionGlow = -1;
        break;
      case 8: // GIRAR_IZQUIERDA (+yaw = izquierda)
        this.modo_activo = "GIRAR_IZQUIERDA";
        this.angularVel = CFG.turn_speed_rad;
        this.trackSpeedL = -CFG.linear_speed * 0.72;
        this.trackSpeedR = CFG.linear_speed * 0.72;
        this.spinGlow = 1;
        break;
      case 7: // GIRAR_DERECHA (-yaw = derecha)
        this.modo_activo = "GIRAR_DERECHA";
        this.angularVel = -CFG.turn_speed_rad;
        this.trackSpeedL = CFG.linear_speed * 0.72;
        this.trackSpeedR = -CFG.linear_speed * 0.72;
        this.spinGlow = -1;
        break;
      case 3: // GIRAR_PALANCA_IZQUIERDA
        this.modo_activo = "PALANCA_IZQUIERDA";
        this.turretVel = CFG.turret_speed_rad;
        this.turretGlow = 1;
        break;
      case 4: // GIRAR_PALANCA_DERECHA
        this.modo_activo = "PALANCA_DERECHA";
        this.turretVel = -CFG.turret_speed_rad;
        this.turretGlow = -1;
        break;
      case 6: // SUBIR_BRAZO
        this.modo_activo = "SUBIR_BRAZO";
        this.armVel = CFG.arm_speed;
        if (this.armProgress >= 0.96) {
          this.armPulseTimer = 0.5;
          this.armPulseDir = -1;
        }
        break;
      case 5: // BAJAR_BRAZO
        this.modo_activo = "BAJAR_BRAZO";
        this.armVel = -CFG.arm_speed;
        if (this.armProgress <= 0.04) {
          this.armPulseTimer = 0.5;
          this.armPulseDir = 1;
        }
        break;
      case 13: // giro 90 izq
        this.modo_activo = "GIRO_90_IZQ";
        this.spinGlow = 1;
        this.giro_discreto = {
          inicio_yaw: this.yaw,
          delta_rad: Math.PI / 2,
          elapsed_s: 0,
          duracion_s: CFG.turn_90_duration_s
        };
        break;
      case 14: // giro 90 der
        this.modo_activo = "GIRO_90_DER";
        this.spinGlow = -1;
        this.giro_discreto = {
          inicio_yaw: this.yaw,
          delta_rad: -Math.PI / 2,
          elapsed_s: 0,
          duracion_s: CFG.turn_90_duration_s
        };
        break;
      case 15: // vuelta 360
        this.modo_activo = "VUELTA_360";
        this.spinGlow = 1;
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
      this.demo_local = null;
      this._detener_vectores_movimiento();
      this.ledOn = !this.ledOn;
      return { disparar_bocina: false };
    }

    if (cod === 10) {
      this.demo_local = null;
      this._detener_vectores_movimiento();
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

    if (!cmd_norm.es_demo_local) {
      this.demo_local = null;
    }

    this._activar_modo_codigo(cod);
    return { disparar_bocina: false };
  }

  step(raw_dt) {
    const dt = clamp(Number(raw_dt) || 0, 0, 0.05);
    if (dt <= 0) return;

    // Pulso acústico prolongado (1.45s) para que las ondas de sonido sean muy claras
    if (this.hornPulse > 0) {
      this.hornPulse = Math.max(0, this.hornPulse - dt / 1.45);
    }

    if (this.armPulseTimer > 0) {
      this.armPulseTimer = Math.max(0, this.armPulseTimer - dt);
    }

    // Secuencia demo local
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

    // Siempre centrada en la plataforma (exhibición en su lugar)
    this.x = 0;
    this.z = 0;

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
      this.yaw += this.angularVel * dt;
      if (this.linearVel !== 0) {
        this.groundScroll += this.linearVel * dt;
      }
    }

    this.trackPhaseL += this.trackSpeedL * dt;
    this.trackPhaseR += this.trackSpeedR * dt;

    if (this.turretVel !== 0) {
      this.turretYaw += this.turretVel * dt;
    }

    if (this.armVel !== 0) {
      this.armProgress = clamp(this.armProgress + this.armVel * dt, 0, 1);
    }

    const target_pitch = this.linearVel * -0.02 + this.armVel * -0.025;
    const target_roll = this.angularVel * 0.022 + this.turretVel * 0.014;
    this.pitchSpring = lerp(this.pitchSpring, target_pitch, Math.min(1, dt * 8));
    this.rollSpring = lerp(this.rollSpring, target_roll, Math.min(1, dt * 8));
  }

  obtener_snapshot() {
    const flex_factor =
      this.armPulseTimer > 0
        ? Math.sin((this.armPulseTimer / 0.5) * Math.PI) * this.armPulseDir
        : 0;
    const angulos = calcular_angulos_brazo(this.armProgress, flex_factor);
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
      groundScroll: this.groundScroll,
      turretVel: this.turretVel,
      armVel: this.armVel,
      directionGlow: this.directionGlow,
      spinGlow: this.spinGlow,
      turretGlow: this.turretGlow,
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

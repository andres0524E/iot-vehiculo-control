/**
 * Orquestador del Gemelo Digital 3D (Excavator 3000).
 * Conecta escena Three.js, cinemática, sincronización AWS WSS/BroadcastChannel y panel de pruebas.
 */
import { twin_config } from "./twin-config.js";
import { normalizar_comando_directo } from "./command-normalizer.js";
import { ExcavatorKinematics } from "./excavator-kinematics.js";
import { Excavator3DScene } from "./excavator-scene.js";
import { TwinSync } from "./twin-sync.js";
import { SoundFx } from "./sound-fx.js";

const viewport = document.getElementById("viewport-3d");
const fallback = document.getElementById("webgl-fallback");
const fallback_text = document.getElementById("webgl-error-text");

const pill_ws = document.getElementById("pill-ws-status");
const txt_ws = document.getElementById("txt-ws-status");
const txt_ws_url = document.getElementById("txt-ws-url");

const hud_fuente = document.getElementById("hud-fuente-badge");
const hud_comando = document.getElementById("hud-comando-actual");
const stat_rumbo = document.getElementById("stat-rumbo");
const stat_cabina = document.getElementById("stat-cabina");
const stat_brazo = document.getElementById("stat-brazo");
const stat_led = document.getElementById("stat-led");
const stat_sound = document.getElementById("stat-sound");

const drawer = document.getElementById("panel-controles");
const btn_toggle_panel = document.getElementById("btn-toggle-panel");
const btn_audio = document.getElementById("btn-audio-toggle");
const icon_audio = document.getElementById("icon-audio-toggle");
const btn_modo = document.getElementById("btn-modo-envio");
const txt_modo = document.getElementById("txt-modo-envio");
const event_log = document.getElementById("event-log");

const kinematics = new ExcavatorKinematics();
const sound_fx = new SoundFx();
let enviar_a_aws = false;
let scene_3d = null;
let raf_id = null;
const eventos_recientes = [];

if (txt_ws_url) {
  txt_ws_url.textContent = `${twin_config.ws_base_url}/ws/vehiculos/${twin_config.id_vehiculo}`;
}

function escape_html(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function actualizar_ws_ui(estado, texto) {
  if (!pill_ws || !txt_ws) return;
  pill_ws.className = "ws-pill";
  if (estado === "online") pill_ws.classList.add("state-online");
  else if (estado === "offline") pill_ws.classList.add("state-offline");
  else pill_ws.classList.add("state-connecting");
  txt_ws.textContent = texto || estado;
}

function registrar_en_bitacora(cmd_norm) {
  if (!event_log || !cmd_norm) return;
  const fecha = new Date(cmd_norm.timestamp || Date.now());
  const hora = Number.isNaN(fecha.getTime())
    ? "--:--:--"
    : fecha.toLocaleTimeString("es-MX", { hour12: false });

  eventos_recientes.unshift({
    etiqueta: cmd_norm.etiqueta || cmd_norm.nombre,
    fuente: cmd_norm.fuente || { etiqueta: "AWS", color: "remoto" },
    hora
  });
  if (eventos_recientes.length > 6) {
    eventos_recientes.length = 6;
  }

  event_log.innerHTML = eventos_recientes
    .map(
      (ev) => `
      <li>
        <div class="event-left">
          <span class="source-badge src-${escape_html(ev.fuente.color)}">${escape_html(ev.fuente.etiqueta)}</span>
          <span>${escape_html(ev.etiqueta)}</span>
        </div>
        <span class="event-time">${escape_html(ev.hora)}</span>
      </li>`
    )
    .join("");
}

function resaltar_boton_activo(codigo) {
  document.querySelectorAll(".cmd-btn[data-codigo]").forEach((btn) => {
    const es_activo = Number(btn.dataset.codigo) === Number(codigo) && Number(codigo) !== 9;
    btn.classList.toggle("active", es_activo);
  });
}

function recibir_comando_normalizado(cmd_norm) {
  if (!cmd_norm) return;
  const res = kinematics.aplicar_comando(cmd_norm);
  if (res.disparar_bocina) {
    sound_fx.playHorn();
  }
  resaltar_boton_activo(cmd_norm.codigo);
  if (!cmd_norm.es_estado_inicial) {
    registrar_en_bitacora(cmd_norm);
  }
}

const twin_sync = new TwinSync({
  onWsStatus: actualizar_ws_ui,
  onCommandEvent: recibir_comando_normalizado
});

async function ejecutar_comando_usuario(codigo) {
  const cod = Number(codigo);
  if (!Number.isFinite(cod)) return;

  if (enviar_a_aws) {
    try {
      await twin_sync.enviar_comando_aws(cod);
      return;
    } catch (err) {
      registrar_en_bitacora({
        etiqueta: `AWS no respondió (${err.message}); aplicado en 3D`,
        fuente: { etiqueta: "Prueba 3D", color: "local" },
        timestamp: new Date().toISOString()
      });
    }
  }

  const norm = normalizar_comando_directo({
    codigo: cod,
    origen: "LOCAL-3D"
  });
  recibir_comando_normalizado(norm);
}

// Botones del panel de pruebas
document.querySelectorAll(".cmd-btn[data-codigo]").forEach((btn) => {
  btn.addEventListener("click", () => {
    ejecutar_comando_usuario(btn.dataset.codigo);
  });
});

// Botones de cámara
document.querySelectorAll(".cam-btn[data-cam-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = btn.dataset.camPreset;
    document.querySelectorAll(".cam-btn").forEach((b) => b.classList.toggle("active", b === btn));
    scene_3d?.setCameraPreset(preset, true);
  });
});

document.getElementById("btn-center-cam")?.addEventListener("click", () => {
  scene_3d?.centerOnExcavator();
});

document.getElementById("btn-reset-pos")?.addEventListener("click", () => {
  kinematics.reiniciar_posicion();
  resaltar_boton_activo(9);
  scene_3d?.centerOnExcavator();
});

document.getElementById("btn-reconnect-ws")?.addEventListener("click", () => {
  twin_sync.conectar_ws();
});

btn_toggle_panel?.addEventListener("click", () => {
  const colapsado = drawer.classList.toggle("collapsed");
  btn_toggle_panel.setAttribute("aria-expanded", String(!colapsado));
});

btn_audio?.addEventListener("click", () => {
  const nuevo = !sound_fx.habilitado;
  sound_fx.establecer_habilitado(nuevo);
  btn_audio.setAttribute("aria-pressed", String(nuevo));
  btn_audio.classList.toggle("active", nuevo);
  icon_audio.className = nuevo ? "bi bi-volume-up-fill" : "bi bi-volume-mute-fill";
});

btn_modo?.addEventListener("click", () => {
  enviar_a_aws = !enviar_a_aws;
  btn_modo.setAttribute("aria-pressed", String(enviar_a_aws));
  btn_modo.classList.toggle("mode-aws", enviar_a_aws);
  btn_modo.classList.toggle("mode-local", !enviar_a_aws);
  txt_modo.textContent = enviar_a_aws ? "Enviar a AWS" : "Solo vista 3D";
});

// Atajos de teclado en escritorio (suelta a Detener en modo Solo vista 3D)
const TECLAS_CONTINUAS = {
  KeyW: 1,
  ArrowUp: 1,
  KeyS: 2,
  ArrowDown: 2,
  KeyA: 8,
  ArrowLeft: 8,
  KeyD: 7,
  ArrowRight: 7,
  KeyQ: 3,
  KeyE: 4,
  KeyR: 6,
  KeyF: 5
};
let tecla_activa = null;

window.addEventListener("keydown", (ev) => {
  if (ev.repeat) return;
  const tag = ev.target?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea") return;

  if (ev.code === "Space") {
    ev.preventDefault();
    tecla_activa = null;
    ejecutar_comando_usuario(9);
    return;
  }
  if (ev.code === "KeyL") {
    ejecutar_comando_usuario(11);
    return;
  }
  if (ev.code === "KeyH") {
    ejecutar_comando_usuario(10);
    return;
  }

  const cod = TECLAS_CONTINUAS[ev.code];
  if (cod) {
    ev.preventDefault();
    tecla_activa = ev.code;
    ejecutar_comando_usuario(cod);
  }
});

window.addEventListener("keyup", (ev) => {
  if (!enviar_a_aws && tecla_activa && ev.code === tecla_activa && TECLAS_CONTINUAS[ev.code]) {
    tecla_activa = null;
    ejecutar_comando_usuario(9);
  }
});

function actualizar_telemetria(snapshot) {
  if (hud_comando) {
    const etiqueta_activo =
      snapshot.modo_activo === "DETENIDO"
        ? snapshot.ultimo_evento?.etiqueta || "En espera"
        : snapshot.ultimo_evento?.etiqueta || snapshot.modo_activo;
    hud_comando.textContent = etiqueta_activo;
  }
  if (hud_fuente && snapshot.ultimo_evento?.fuente) {
    const f = snapshot.ultimo_evento.fuente;
    hud_fuente.className = `source-badge src-${f.color || "local"}`;
    hud_fuente.textContent = f.etiqueta || "Listo";
  }
  if (stat_rumbo) stat_rumbo.textContent = `${snapshot.rumbo_deg}°`;
  if (stat_cabina) stat_cabina.textContent = `${snapshot.cabina_deg}°`;
  if (stat_brazo) stat_brazo.textContent = `${snapshot.armPercent}%`;
  if (stat_led) stat_led.textContent = snapshot.ledOn ? "LED ON" : "LED OFF";
  if (stat_sound) stat_sound.textContent = snapshot.soundOn ? "SONIDO ON" : "SILENCIO";
}

// Arranque de escena 3D y bucle principal
scene_3d = new Excavator3DScene(viewport, {
  onReady: () => {
    if (fallback) fallback.hidden = true;
  },
  onError: (err) => {
    if (fallback) fallback.hidden = false;
    if (fallback_text) {
      fallback_text.textContent = err?.message || "Error al inicializar contexto gráfico WebGL.";
    }
  }
});

twin_sync.iniciar();

let last_ts = performance.now();
function animar(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last_ts) / 1000));
  last_ts = now;

  kinematics.step(dt);
  const snapshot = kinematics.obtener_snapshot();
  scene_3d.renderFrame(snapshot, dt, now / 1000);
  actualizar_telemetria(snapshot);

  raf_id = requestAnimationFrame(animar);
}

raf_id = requestAnimationFrame(animar);

window.addEventListener("beforeunload", () => {
  if (raf_id) cancelAnimationFrame(raf_id);
  twin_sync.desconectar();
  scene_3d?.dispose();
});

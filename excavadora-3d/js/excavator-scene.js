/**
 * Escena 3D interactiva (Three.js) para Excavator 3000.
 * Soporta modo pantalla completa y modo embebido compacto, con banda rodante
 * en su lugar (treadmill UV), brújula fija exterior y pausa automática.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createExcavatorModel } from "./excavator-model.js";

function crear_textura_cinta_suelo() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#2d313a";
  ctx.fillRect(0, 0, size, size);

  // Grano sutil de gravilla / arena compacta repetible
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const alpha = 0.04 + Math.random() * 0.06;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Bandas transversales para hacer muy evidente el desplazamiento al avanzar/retroceder
  ctx.strokeStyle = "rgba(255, 194, 51, 0.14)";
  ctx.lineWidth = 3;
  const step = size / 4;
  for (let i = 0; i < 4; i++) {
    const y = i * step + 16;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
  }

  return canvas;
}

function crear_textura_brujula_anillo() {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Anillo exterior graduado
  ctx.beginPath();
  ctx.arc(cx, cy, 440, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 194, 51, 0.55)";
  ctx.lineWidth = 6;
  ctx.stroke();

  for (let deg = 0; deg < 360; deg += 15) {
    const rad_ang = (deg * Math.PI) / 180;
    const es_90 = deg % 90 === 0;
    const r1 = es_90 ? 406 : 422;
    const r2 = 440;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(rad_ang) * r1, cy + Math.cos(rad_ang) * r1);
    ctx.lineTo(cx + Math.sin(rad_ang) * r2, cy + Math.cos(rad_ang) * r2);
    ctx.strokeStyle = es_90 ? "rgba(255, 204, 77, 0.9)" : "rgba(255, 194, 51, 0.35)";
    ctx.lineWidth = es_90 ? 4 : 2;
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(255, 212, 102, 0.92)";
  ctx.font = "800 30px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("0° FRENTE", cx, cy + 476);
  ctx.fillText("180°", cx, cy - 476);
  ctx.fillText("90° IZQ", cx + 474, cy);
  ctx.fillText("90° DER", cx - 474, cy);

  return canvas;
}

export class Excavator3DScene {
  constructor(container_el, { compact = false, initialPreset = "orbit", onReady = null, onError = null } = {}) {
    this.container = container_el;
    this.compact = Boolean(compact);
    this.onReady = onReady;
    this.onError = onError;

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.pmrem = null;
    this.env_rt = null;
    this.model = null;
    this.treadmill_holder = null;
    this.tex_cinta = null;
    this.resize_observer = null;

    this.camera_preset = initialPreset || "orbit";
    this.ultimo_snapshot = null;
    this.paused = false;
    this.disposed = false;

    this._init();
  }

  _init() {
    try {
      const width = Math.max(180, this.container.clientWidth || window.innerWidth);
      const height = Math.max(140, this.container.clientHeight || window.innerHeight);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.container.appendChild(this.renderer.domElement);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x181b23);
      this.scene.fog = new THREE.FogExp2(0x181b23, 0.036);

      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.env_rt = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.env_rt.texture;

      this.camera = new THREE.PerspectiveCamera(this.compact ? 40 : 42, width / height, 0.1, 70);
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.09;
      this.controls.enablePan = !this.compact;
      this.controls.minDistance = 2.6;
      this.controls.maxDistance = 12;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.06;

      this._build_lights();
      this._build_environment();

      this.model = createExcavatorModel(THREE);
      this.scene.add(this.model.root);
      this.scene.add(this.model.dustGroup);

      this.setCameraPreset(this.camera_preset, true);

      if (typeof ResizeObserver !== "undefined") {
        this.resize_observer = new ResizeObserver(() => this.resize());
        this.resize_observer.observe(this.container);
      }
      window.addEventListener("resize", this._on_window_resize);

      this.onReady?.();
    } catch (err) {
      this.onError?.(err);
    }
  }

  _on_window_resize = () => {
    this.resize();
  };

  _build_lights() {
    const hemi = new THREE.HemisphereLight(0xe4ecfa, 0x262420, 0.9);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4df, 2.1);
    sun.position.set(6.5, 10.5, 5.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 26;
    const d = 6;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x88b4ff, 0.7);
    rim.position.set(-6, 4.5, -5);
    this.scene.add(rim);
  }

  _build_environment() {
    // Base amplia de estudio
    const suelo_fondo = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x1b1e27, roughness: 0.94, metalness: 0.05 })
    );
    suelo_fondo.rotation.x = -Math.PI / 2;
    suelo_fondo.position.y = -0.015;
    suelo_fondo.receiveShadow = true;
    this.scene.add(suelo_fondo);

    // Banda rodante central alineada al rumbo de la excavadora (scroll UV para Avanzar/Retroceder)
    this.tex_cinta = new THREE.CanvasTexture(crear_textura_cinta_suelo());
    this.tex_cinta.colorSpace = THREE.SRGBColorSpace;
    this.tex_cinta.wrapS = THREE.RepeatWrapping;
    this.tex_cinta.wrapT = THREE.RepeatWrapping;
    this.tex_cinta.repeat.set(5, 5);
    this.tex_cinta.anisotropy = 4;

    this.treadmill_holder = new THREE.Group();
    this.scene.add(this.treadmill_holder);

    const disco_cinta = new THREE.Mesh(
      new THREE.CircleGeometry(2.95, 48),
      new THREE.MeshStandardMaterial({
        map: this.tex_cinta,
        roughness: 0.88,
        metalness: 0.08
      })
    );
    disco_cinta.rotation.x = -Math.PI / 2;
    disco_cinta.receiveShadow = true;
    this.treadmill_holder.add(disco_cinta);

    // Anillo exterior fijo de brújula (para apreciar giros 90° / 360° y rotación de cabina)
    const tex_brujula = new THREE.CanvasTexture(crear_textura_brujula_anillo());
    tex_brujula.colorSpace = THREE.SRGBColorSpace;
    tex_brujula.anisotropy = 4;

    const anillo_brujula = new THREE.Mesh(
      new THREE.RingGeometry(2.85, 3.65, 64),
      new THREE.MeshBasicMaterial({
        map: tex_brujula,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    anillo_brujula.rotation.x = -Math.PI / 2;
    anillo_brujula.position.y = 0.01;
    this.scene.add(anillo_brujula);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  setCameraPreset(preset, snap = true) {
    this.camera_preset = preset || "orbit";
    if (!snap || !this.camera || !this.controls) return;

    const zoom = this.compact ? 0.92 : 1.0;

    if (this.camera_preset === "orbit" || this.camera_preset === "follow") {
      // Ángulo 3/4 delantero-izquierdo que luce la cabina blanca, calcomanía 970 y brazo TRUCK
      this.controls.target.set(0.0, 0.96, 0.62);
      this.camera.position.set(4.1 * zoom, 2.45 * zoom, 3.35 * zoom);
    } else if (this.camera_preset === "arm" || this.camera_preset === "front") {
      this.controls.target.set(-0.05, 1.02, 1.15);
      this.camera.position.set(3.5 * zoom, 1.55 * zoom, 1.85 * zoom);
    } else if (this.camera_preset === "top") {
      this.controls.target.set(0, 0.35, 0.45);
      this.camera.position.set(0.01, 6.4 * zoom, 0.75 * zoom);
    }
    this.controls.update();
  }

  centerOnExcavator() {
    this.setCameraPreset(this.camera_preset, true);
  }

  resize() {
    if (!this.renderer || !this.camera || !this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width < 20 || height < 20) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  renderFrame(snapshot, dt, elapsed_s) {
    if (this.disposed || this.paused || !this.renderer || !this.scene || !this.camera) return;
    this.ultimo_snapshot = snapshot;

    // Banda rodante alineada al rumbo yaw con scroll en UV cuando avanza o retrocede
    if (this.treadmill_holder && this.tex_cinta) {
      this.treadmill_holder.rotation.y = snapshot.yaw || 0;
      this.tex_cinta.offset.y = -(Number(snapshot.groundScroll) || 0) * 0.42;
    }

    this.model.update(snapshot, dt, elapsed_s);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener("resize", this._on_window_resize);
    this.resize_observer?.disconnect();
    this.controls?.dispose();
    this.model?.dispose();
    this.tex_cinta?.dispose();
    this.env_rt?.dispose();
    this.pmrem?.dispose();
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}

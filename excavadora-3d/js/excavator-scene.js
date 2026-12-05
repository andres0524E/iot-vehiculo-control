/**
 * Escena 3D interactiva (Three.js) para el Gemelo Digital de Excavator 3000.
 * Incluye entorno de estudio, pista de pruebas con brújula, montículo de tierra,
 * seguimiento suave de cámara y presets de visualización.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createExcavatorModel } from "./excavator-model.js";

function crear_textura_suelo() {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const cx = size / 2;
  const cy = size / 2;

  // Base de concreto / grava oscura
  const rad = ctx.createRadialGradient(cx, cy, 40, cx, cy, size * 0.52);
  rad.addColorStop(0, "#31353e");
  rad.addColorStop(0.65, "#262930");
  rad.addColorStop(1, "#191b20");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Grano sutil de gravilla
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const alpha = 0.03 + Math.random() * 0.05;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Cuadrícula técnica sutil
  ctx.strokeStyle = "rgba(255, 194, 51, 0.07)";
  ctx.lineWidth = 1;
  const step = size / 16;
  for (let i = 0; i <= 16; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Anillos de brújula para visualizar giros de 90° y 360°
  const radios = [130, 260, 415];
  radios.forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = idx === 2 ? "rgba(255, 194, 51, 0.42)" : "rgba(255, 194, 51, 0.20)";
    ctx.lineWidth = idx === 2 ? 4 : 2;
    ctx.stroke();
  });

  // Marcas cada 15° en el anillo exterior
  for (let deg = 0; deg < 360; deg += 15) {
    const rad_ang = (deg * Math.PI) / 180;
    const es_90 = deg % 90 === 0;
    const r1 = es_90 ? 388 : 400;
    const r2 = 415;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(rad_ang) * r1, cy + Math.cos(rad_ang) * r1);
    ctx.lineTo(cx + Math.sin(rad_ang) * r2, cy + Math.cos(rad_ang) * r2);
    ctx.strokeStyle = es_90 ? "rgba(255, 194, 51, 0.72)" : "rgba(255, 194, 51, 0.28)";
    ctx.lineWidth = es_90 ? 3 : 1.5;
    ctx.stroke();
  }

  // Etiquetas de dirección (+Z apunta hacia abajo en UV canvas estándar)
  ctx.fillStyle = "rgba(255, 206, 84, 0.72)";
  ctx.font = "700 22px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("0° FRENTE", cx, cy + 448);
  ctx.fillText("180°", cx, cy - 448);
  ctx.fillText("90° IZQ", cx + 455, cy);
  ctx.fillText("90° DER", cx - 455, cy);

  return canvas;
}

export class Excavator3DScene {
  constructor(container_el, { onReady = null, onError = null } = {}) {
    this.container = container_el;
    this.onReady = onReady;
    this.onError = onError;

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.pmrem = null;
    this.env_rt = null;
    this.model = null;
    this.resize_observer = null;

    this.camera_preset = "orbit";
    this.follow_target = new THREE.Vector3(0, 0.9, 0.4);
    this.ultimo_snapshot = null;
    this.disposed = false;

    this._init();
  }

  _init() {
    try {
      const width = Math.max(320, this.container.clientWidth || window.innerWidth);
      const height = Math.max(240, this.container.clientHeight || window.innerHeight);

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
      this.scene.background = new THREE.Color(0x161920);
      this.scene.fog = new THREE.FogExp2(0x161920, 0.028);

      // Iluminación IBL de estudio para metal, pintura amarilla y cromo
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.env_rt = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.env_rt.texture;

      this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 90);
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.minDistance = 2.4;
      this.controls.maxDistance = 18;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.05;

      this._build_lights();
      this._build_environment();

      this.model = createExcavatorModel(THREE);
      this.scene.add(this.model.root);
      this.scene.add(this.model.dustGroup);

      this.setCameraPreset("orbit");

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
    const hemi = new THREE.HemisphereLight(0xdce6f5, 0x262420, 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4df, 2.1);
    sun.position.set(7.5, 11.5, 6.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 32;
    const d = 10;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x88b4ff, 0.65);
    rim.position.set(-7, 5, -6);
    this.scene.add(rim);
  }

  _build_environment() {
    const tex_suelo = new THREE.CanvasTexture(crear_textura_suelo());
    tex_suelo.colorSpace = THREE.SRGBColorSpace;
    tex_suelo.anisotropy = 4;

    const piso = new THREE.Mesh(
      new THREE.CircleGeometry(13.5, 64),
      new THREE.MeshStandardMaterial({
        map: tex_suelo,
        roughness: 0.88,
        metalness: 0.08
      })
    );
    piso.rotation.x = -Math.PI / 2;
    piso.receiveShadow = true;
    this.scene.add(piso);

    // Anillo perimetral amarillo/negro
    const borde = new THREE.Mesh(
      new THREE.RingGeometry(11.3, 11.6, 64),
      new THREE.MeshStandardMaterial({ color: 0xe39d24, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })
    );
    borde.rotation.x = -Math.PI / 2;
    borde.position.y = 0.01;
    this.scene.add(borde);

    // Montículo de tierra excavable al frente (+Z = 3.35)
    const mat_tierra = new THREE.MeshStandardMaterial({ color: 0x5c4734, roughness: 0.96, metalness: 0.0 });
    const monticulo_geo = new THREE.SphereGeometry(1.15, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    const monticulo = new THREE.Mesh(monticulo_geo, mat_tierra);
    monticulo.scale.set(1.25, 0.34, 1.05);
    monticulo.position.set(-0.2, -0.02, 3.35);
    monticulo.receiveShadow = true;
    monticulo.castShadow = true;
    this.scene.add(monticulo);

    // Rocas decorativas alrededor del montículo
    const mat_roca = new THREE.MeshStandardMaterial({ color: 0x676b73, roughness: 0.9, metalness: 0.05 });
    const roca_geo = new THREE.DodecahedronGeometry(0.14, 0);
    const coords_rocas = [
      [-1.0, 0.08, 3.2],
      [0.65, 0.07, 3.7],
      [-0.45, 0.12, 4.15],
      [0.25, 0.15, 2.85],
      [-0.85, 0.06, 2.75]
    ];
    coords_rocas.forEach(([rx, ry, rz], idx) => {
      const roca = new THREE.Mesh(roca_geo, mat_roca);
      roca.position.set(rx, ry, rz);
      roca.scale.setScalar(0.75 + (idx % 3) * 0.28);
      roca.rotation.set(idx, idx * 0.7, 0);
      roca.castShadow = true;
      roca.receiveShadow = true;
      this.scene.add(roca);
    });

    // Conos de obra perimetrales
    const mat_cono = new THREE.MeshStandardMaterial({ color: 0xf4651c, roughness: 0.45 });
    const mat_franja = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.35 });
    const cono_base_geo = new THREE.BoxGeometry(0.32, 0.04, 0.32);
    const cono_cuerpo_geo = new THREE.ConeGeometry(0.12, 0.42, 12);
    const cono_franja_geo = new THREE.CylinderGeometry(0.065, 0.088, 0.10, 12);

    const angs_conos = [0.6, 2.2, 3.9, 5.4];
    angs_conos.forEach((a) => {
      const g = new THREE.Group();
      const base = new THREE.Mesh(cono_base_geo, mat_cono);
      base.position.y = 0.02;
      const cuerpo = new THREE.Mesh(cono_cuerpo_geo, mat_cono);
      cuerpo.position.y = 0.23;
      cuerpo.castShadow = true;
      const franja = new THREE.Mesh(cono_franja_geo, mat_franja);
      franja.position.y = 0.24;
      g.add(base, cuerpo, franja);
      g.position.set(Math.sin(a) * 6.8, 0, Math.cos(a) * 6.8);
      this.scene.add(g);
    });
  }

  setCameraPreset(preset, snap = true) {
    this.camera_preset = preset || "orbit";
    if (!snap || !this.camera || !this.controls) return;

    const s = this.ultimo_snapshot || { x: 0, z: 0, yaw: 0 };
    const cx = s.x;
    const cz = s.z;
    const yaw = s.yaw || 0;

    if (this.camera_preset === "orbit") {
      // Ángulo hero 3/4 delantero izquierdo idéntico a la foto de referencia
      this.controls.target.set(cx, 1.0, cz + 0.55);
      this.camera.position.set(cx + 4.35, 2.65, cz + 3.45);
    } else if (this.camera_preset === "follow") {
      const back_x = cx - Math.sin(yaw) * 4.8;
      const back_z = cz - Math.cos(yaw) * 4.8;
      this.controls.target.set(cx + Math.sin(yaw) * 0.8, 1.0, cz + Math.cos(yaw) * 0.8);
      this.camera.position.set(back_x + 1.2, 2.9, back_z);
    } else if (this.camera_preset === "arm") {
      this.controls.target.set(cx - 0.1, 1.15, cz + 1.8);
      this.camera.position.set(cx + 3.8, 1.65, cz + 1.6);
    } else if (this.camera_preset === "top") {
      this.controls.target.set(cx, 0.3, cz + 0.3);
      this.camera.position.set(cx + 0.01, 8.6, cz + 0.8);
    }
    this.controls.update();
  }

  centerOnExcavator() {
    this.setCameraPreset(this.camera_preset, true);
  }

  resize() {
    if (!this.renderer || !this.camera || !this.container) return;
    const width = Math.max(200, this.container.clientWidth);
    const height = Math.max(200, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  renderFrame(snapshot, dt, elapsed_s) {
    if (this.disposed || !this.renderer || !this.scene || !this.camera) return;
    this.ultimo_snapshot = snapshot;

    this.model.update(snapshot, dt, elapsed_s);

    // Seguimiento suave del punto objetivo según movimiento de la excavadora
    if (this.camera_preset === "follow") {
      const target_x = snapshot.x + Math.sin(snapshot.yaw) * 0.6;
      const target_z = snapshot.z + Math.cos(snapshot.yaw) * 0.6;
      const alpha = Math.min(1, dt * 4.5);
      const dx = target_x - this.controls.target.x;
      const dz = target_z - this.controls.target.z;
      this.controls.target.x += dx * alpha;
      this.controls.target.z += dz * alpha;
      this.camera.position.x += dx * alpha;
      this.camera.position.z += dz * alpha;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener("resize", this._on_window_resize);
    this.resize_observer?.disconnect();
    this.controls?.dispose();
    this.model?.dispose();
    this.env_rt?.dispose();
    this.pmrem?.dispose();
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}

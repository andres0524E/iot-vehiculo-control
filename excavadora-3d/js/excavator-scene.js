/**
 * Escena 3D interactiva (Three.js) para Excavator 3000.
 * Ambiente ligero de patio de obra al atardecer: cúpula de cielo degradada,
 * suelo arenoso compactado con banda rodante en su lugar, brújula exterior
 * y utilería low-poly ligera sin sobrecargar dispositivos móviles.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createExcavatorModel } from "./excavator-model.js";

function crear_textura_cielo_atardecer() {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, "#121826");
  grad.addColorStop(0.28, "#1f2a3f");
  grad.addColorStop(0.46, "#463a35");
  grad.addColorStop(0.515, "#9c6838");
  grad.addColorStop(0.56, "#3a2e27");
  grad.addColorStop(1.0, "#211c19");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);

  return canvas;
}

function crear_textura_terreno_exterior() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const cx = size / 2;
  const cy = size / 2;
  const rad = ctx.createRadialGradient(cx, cy, 40, cx, cy, size * 0.5);
  rad.addColorStop(0, "#624f3d");
  rad.addColorStop(0.55, "#4b3d31");
  rad.addColorStop(1, "#27211e");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Grano orgánico de arena y grava compactada
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const alpha = 0.04 + Math.random() * 0.08;
    ctx.fillStyle = Math.random() > 0.45 ? `rgba(245,220,185,${alpha})` : `rgba(24,18,12,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  return canvas;
}

function crear_textura_cinta_suelo() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#594939";
  ctx.fillRect(0, 0, size, size);

  // Grano de tierra compactada repetible sin costuras
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const alpha = 0.05 + Math.random() * 0.08;
    ctx.fillStyle = Math.random() > 0.48 ? `rgba(240,214,178,${alpha})` : `rgba(32,24,16,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Huellas sutiles de orugas izquierda y derecha + bandas ámbar para evidenciar el avance
  ctx.fillStyle = "rgba(28, 22, 16, 0.16)";
  ctx.fillRect(92, 0, 88, size);
  ctx.fillRect(332, 0, 88, size);

  ctx.strokeStyle = "rgba(255, 194, 51, 0.22)";
  ctx.lineWidth = 3;
  const step = size / 4;
  for (let i = 0; i < 4; i++) {
    const y = i * step + 18;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  return canvas;
}

function crear_textura_barrera_obra() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#e6a425";
  ctx.fillRect(0, 0, 128, 64);

  ctx.fillStyle = "#1c1f25";
  for (let x = -64; x < 192; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 16, 64);
    ctx.lineTo(x + 48, 0);
    ctx.lineTo(x + 32, 0);
    ctx.closePath();
    ctx.fill();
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

  ctx.beginPath();
  ctx.arc(cx, cy, 440, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 198, 64, 0.62)";
  ctx.lineWidth = 6;
  ctx.stroke();

  for (let deg = 0; deg < 360; deg += 15) {
    const rad_ang = (deg * Math.PI) / 180;
    const es_90 = deg % 90 === 0;
    const r1 = es_90 ? 404 : 422;
    const r2 = 440;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(rad_ang) * r1, cy + Math.cos(rad_ang) * r1);
    ctx.lineTo(cx + Math.sin(rad_ang) * r2, cy + Math.cos(rad_ang) * r2);
    ctx.strokeStyle = es_90 ? "rgba(255, 210, 88, 0.92)" : "rgba(255, 194, 51, 0.40)";
    ctx.lineWidth = es_90 ? 4 : 2;
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(255, 224, 130, 0.95)";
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

    this.scene_geoms = [];
    this.scene_mats = [];
    this.scene_texs = [];

    this.camera_preset = initialPreset || "orbit";
    this.ultimo_snapshot = null;
    this.paused = false;
    this.disposed = false;

    this._init();
  }

  _reg_geom(g) {
    this.scene_geoms.push(g);
    return g;
  }

  _reg_mat(m) {
    this.scene_mats.push(m);
    return m;
  }

  _reg_tex(t) {
    this.scene_texs.push(t);
    return t;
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
      this.scene.background = new THREE.Color(0x232024);
      this.scene.fog = new THREE.FogExp2(0x282428, 0.028);

      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.env_rt = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.env_rt.texture;

      this.camera = new THREE.PerspectiveCamera(this.compact ? 40 : 42, width / height, 0.1, 110);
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
    const hemi = new THREE.HemisphereLight(0xffebd2, 0x3b3129, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe7c2, 2.25);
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

    const rim = new THREE.DirectionalLight(0x7aa7e8, 0.78);
    rim.position.set(-6, 4.5, -5);
    this.scene.add(rim);
  }

  _build_environment() {
    // 1. Cúpula de cielo crepuscular / hora dorada (1 esfera ligera)
    const tex_cielo = this._reg_tex(new THREE.CanvasTexture(crear_textura_cielo_atardecer()));
    tex_cielo.colorSpace = THREE.SRGBColorSpace;
    const cielo = new THREE.Mesh(
      this._reg_geom(new THREE.SphereGeometry(48, 24, 16)),
      this._reg_mat(new THREE.MeshBasicMaterial({ map: tex_cielo, side: THREE.BackSide, fog: false }))
    );
    this.scene.add(cielo);

    // 2. Suelo amplio de patio arenoso compactado
    const tex_terreno = this._reg_tex(new THREE.CanvasTexture(crear_textura_terreno_exterior()));
    tex_terreno.colorSpace = THREE.SRGBColorSpace;
    tex_terreno.anisotropy = 4;

    const suelo_fondo = new THREE.Mesh(
      this._reg_geom(new THREE.CircleGeometry(22, 48)),
      this._reg_mat(
        new THREE.MeshStandardMaterial({
          map: tex_terreno,
          roughness: 0.94,
          metalness: 0.04
        })
      )
    );
    suelo_fondo.rotation.x = -Math.PI / 2;
    suelo_fondo.position.y = -0.015;
    suelo_fondo.receiveShadow = true;
    this.scene.add(suelo_fondo);

    // 3. Banda rodante central alineada al rumbo yaw (scroll UV al avanzar/retroceder)
    this.tex_cinta = this._reg_tex(new THREE.CanvasTexture(crear_textura_cinta_suelo()));
    this.tex_cinta.colorSpace = THREE.SRGBColorSpace;
    this.tex_cinta.wrapS = THREE.RepeatWrapping;
    this.tex_cinta.wrapT = THREE.RepeatWrapping;
    this.tex_cinta.repeat.set(5, 5);
    this.tex_cinta.anisotropy = 4;

    this.treadmill_holder = new THREE.Group();
    this.scene.add(this.treadmill_holder);

    const disco_cinta = new THREE.Mesh(
      this._reg_geom(new THREE.CircleGeometry(2.85, 48)),
      this._reg_mat(
        new THREE.MeshStandardMaterial({
          map: this.tex_cinta,
          roughness: 0.90,
          metalness: 0.06
        })
      )
    );
    disco_cinta.rotation.x = -Math.PI / 2;
    disco_cinta.receiveShadow = true;
    this.treadmill_holder.add(disco_cinta);

    // Bordillo oscuro sutil alrededor de la banda rodante
    const bordillo = new THREE.Mesh(
      this._reg_geom(new THREE.RingGeometry(2.83, 2.91, 48)),
      this._reg_mat(
        new THREE.MeshStandardMaterial({ color: 0x252932, roughness: 0.7, metalness: 0.25, side: THREE.DoubleSide })
      )
    );
    bordillo.rotation.x = -Math.PI / 2;
    bordillo.position.y = 0.008;
    this.scene.add(bordillo);

    // 4. Anillo exterior fijo de brújula
    const tex_brujula = this._reg_tex(new THREE.CanvasTexture(crear_textura_brujula_anillo()));
    tex_brujula.colorSpace = THREE.SRGBColorSpace;
    tex_brujula.anisotropy = 4;

    const anillo_brujula = new THREE.Mesh(
      this._reg_geom(new THREE.RingGeometry(2.91, 3.58, 64)),
      this._reg_mat(
        new THREE.MeshBasicMaterial({
          map: tex_brujula,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      )
    );
    anillo_brujula.rotation.x = -Math.PI / 2;
    anillo_brujula.position.y = 0.012;
    this.scene.add(anillo_brujula);

    // 5. Utilería low-poly ligera en el perímetro (fuera del eje de cámara principal)
    const mat_arena = this._reg_mat(new THREE.MeshStandardMaterial({ color: 0x765d43, roughness: 0.96, metalness: 0.0 }));
    const mat_tierra_oscura = this._reg_mat(new THREE.MeshStandardMaterial({ color: 0x614b37, roughness: 0.96, metalness: 0.0 }));
    const geo_monticulo = this._reg_geom(new THREE.SphereGeometry(1.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2));

    const monticulos = [
      { pos: [-4.5, -0.02, -3.1], scale: [1.35, 0.42, 1.1], mat: mat_arena },
      { pos: [3.9, -0.02, -4.3], scale: [1.15, 0.34, 0.95], mat: mat_tierra_oscura },
      { pos: [-5.1, -0.02, 2.2], scale: [0.95, 0.28, 0.85], mat: mat_arena }
    ];
    for (const m of monticulos) {
      const mesh = new THREE.Mesh(geo_monticulo, m.mat);
      mesh.position.set(m.pos[0], m.pos[1], m.pos[2]);
      mesh.scale.set(m.scale[0], m.scale[1], m.scale[2]);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // Piedras pequeñas compartiendo 1 geometría y 1 material
    const geo_roca = this._reg_geom(new THREE.DodecahedronGeometry(0.14, 0));
    const mat_roca = this._reg_mat(new THREE.MeshStandardMaterial({ color: 0x6f7279, roughness: 0.9, metalness: 0.05 }));
    const pos_rocas = [
      [-3.8, 0.07, -2.5],
      [-4.1, 0.09, -3.8],
      [3.2, 0.06, -3.7],
      [-4.5, 0.08, 1.8],
      [-4.9, 0.05, 2.7],
      [4.5, 0.07, -3.9]
    ];
    pos_rocas.forEach(([rx, ry, rz], idx) => {
      const roca = new THREE.Mesh(geo_roca, mat_roca);
      roca.position.set(rx, ry, rz);
      roca.scale.setScalar(0.75 + (idx % 3) * 0.25);
      roca.rotation.set(idx * 0.6, idx * 0.9, 0);
      roca.receiveShadow = true;
      this.scene.add(roca);
    });

    // Conos de seguridad (geometrías y materiales reutilizados)
    const mat_cono = this._reg_mat(new THREE.MeshStandardMaterial({ color: 0xf4651c, roughness: 0.45 }));
    const mat_franja = this._reg_mat(new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.35 }));
    const geo_cbase = this._reg_geom(new THREE.BoxGeometry(0.30, 0.04, 0.30));
    const geo_ccuerpo = this._reg_geom(new THREE.ConeGeometry(0.11, 0.40, 10));
    const geo_cfranja = this._reg_geom(new THREE.CylinderGeometry(0.06, 0.082, 0.09, 10));

    [-2.35, -1.05, 0.15, 2.35].forEach((ang) => {
      const g = new THREE.Group();
      const base = new THREE.Mesh(geo_cbase, mat_cono);
      base.position.y = 0.02;
      const cuerpo = new THREE.Mesh(geo_ccuerpo, mat_cono);
      cuerpo.position.y = 0.22;
      const franja = new THREE.Mesh(geo_cfranja, mat_franja);
      franja.position.y = 0.23;
      g.add(base, cuerpo, franja);
      g.position.set(Math.sin(ang) * 4.35, 0, Math.cos(ang) * 4.35);
      this.scene.add(g);
    });

    // 2 barreras de obra amarillas/negras en el fondo trasero
    const tex_barrera = this._reg_tex(new THREE.CanvasTexture(crear_textura_barrera_obra()));
    tex_barrera.colorSpace = THREE.SRGBColorSpace;
    const mat_barrera = this._reg_mat(new THREE.MeshStandardMaterial({ map: tex_barrera, roughness: 0.48 }));
    const mat_poste = this._reg_mat(new THREE.MeshStandardMaterial({ color: 0x262a33, roughness: 0.7, metalness: 0.3 }));
    const geo_tabla = this._reg_geom(new THREE.BoxGeometry(1.45, 0.22, 0.06));
    const geo_pata = this._reg_geom(new THREE.BoxGeometry(0.08, 0.56, 0.08));

    [
      { pos: [-2.4, 0, -4.65], rotY: 0.36 },
      { pos: [2.5, 0, -4.55], rotY: -0.34 }
    ].forEach((b) => {
      const g = new THREE.Group();
      const tabla = new THREE.Mesh(geo_tabla, mat_barrera);
      tabla.position.y = 0.44;
      const pata_i = new THREE.Mesh(geo_pata, mat_poste);
      pata_i.position.set(-0.56, 0.28, 0);
      const pata_d = new THREE.Mesh(geo_pata, mat_poste);
      pata_d.position.set(0.56, 0.28, 0);
      g.add(tabla, pata_i, pata_d);
      g.position.set(b.pos[0], b.pos[1], b.pos[2]);
      g.rotation.y = b.rotY;
      this.scene.add(g);
    });
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  setCameraPreset(preset, snap = true) {
    this.camera_preset = preset || "orbit";
    if (!snap || !this.camera || !this.controls) return;

    const zoom = this.compact ? 0.92 : 1.0;

    if (this.camera_preset === "orbit" || this.camera_preset === "follow") {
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
    this.scene_geoms.forEach((g) => g.dispose());
    this.scene_mats.forEach((m) => m.dispose());
    this.scene_texs.forEach((t) => t.dispose());
    this.env_rt?.dispose();
    this.pmrem?.dispose();
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}

/**
 * Modelo 3D procedural de la excavadora 1/64 "Excavator 3000 / 970" (Three.js).
 * Construido sin assets binarios externos: orugas articuladas, torreta rotatoria,
 * cabina blanca con foco LED real, brazo de 3 eslabones y 4 pistones hidráulicos.
 */

function crear_textura_calcomania(titulo, subtitulo, { ancho = 512, alto = 256, es_boom = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#e39d24";
  ctx.fillRect(0, 0, ancho, alto);

  if (es_boom) {
    // Franja industrial oscura estilo "TRUCK" en el brazo
    ctx.fillStyle = "#1c1f24";
    ctx.beginPath();
    ctx.moveTo(28, alto * 0.28);
    ctx.lineTo(ancho - 36, alto * 0.28);
    ctx.lineTo(ancho - 64, alto * 0.72);
    ctx.lineTo(14, alto * 0.72);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#ffc43b";
    ctx.font = "900 58px system-ui, -apple-system, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(titulo, 52, alto * 0.51);

    ctx.fillStyle = "#d9dfe8";
    ctx.font = "700 22px monospace";
    ctx.fillText(subtitulo, ancho - 165, alto * 0.52);
  } else {
    // Panel lateral "970" con franjas diagonales industriales
    ctx.fillStyle = "#22252b";
    ctx.fillRect(0, 0, ancho, 22);
    ctx.fillRect(0, alto - 22, ancho, 22);

    ctx.fillStyle = "#191c21";
    for (let i = 0; i < 4; i++) {
      const bx = 280 + i * 52;
      ctx.beginPath();
      ctx.moveTo(bx, 42);
      ctx.lineTo(bx + 26, 42);
      ctx.lineTo(bx - 6, alto - 42);
      ctx.lineTo(bx - 32, alto - 42);
      ctx.closePath();
      ctx.fill();
    }

    // Rejilla oscura trasera
    ctx.fillStyle = "#181a1f";
    for (let y = 52; y < alto - 48; y += 22) {
      ctx.fillRect(ancho - 92, y, 64, 10);
    }

    ctx.fillStyle = "#1b1d22";
    ctx.font = "900 104px system-ui, -apple-system, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(titulo, 30, alto * 0.48);

    ctx.fillStyle = "#2b2e35";
    ctx.font = "700 28px monospace";
    ctx.fillText(subtitulo, 36, alto * 0.77);
  }

  return canvas;
}

function crear_geometria_extruida(THREE, puntos_2d, profundidad, bevel = 0.014) {
  const shape = new THREE.Shape();
  shape.moveTo(puntos_2d[0][0], puntos_2d[0][1]);
  for (let i = 1; i < puntos_2d.length; i++) {
    shape.lineTo(puntos_2d[i][0], puntos_2d[i][1]);
  }
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: profundidad,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 12
  });
  geom.translate(0, 0, -profundidad / 2);
  return geom;
}

function crear_geometria_estadio(THREE, half_len, radius, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-half_len, radius);
  shape.lineTo(half_len, radius);
  shape.absarc(half_len, 0, radius, Math.PI / 2, -Math.PI / 2, true);
  shape.lineTo(-half_len, -radius);
  shape.absarc(-half_len, 0, radius, -Math.PI / 2, Math.PI / 2, true);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 16
  });
  geom.translate(0, 0, -depth / 2);
  return geom;
}

function posicionar_zapata_estadio(mesh, s_norm, half_len, radius) {
  const l_top = half_len * 2;
  const l_arc = Math.PI * radius;
  const perimetro = 2 * l_top + 2 * l_arc;
  const s = (((s_norm % 1) + 1) % 1) * perimetro;

  let z = 0;
  let y = 0;
  let rot_x = 0;

  if (s < l_top) {
    // Tramo superior hacia +Z
    z = -half_len + s;
    y = radius;
    rot_x = 0;
  } else if (s < l_top + l_arc) {
    // Semicírculo delantero (+Z) bajando
    const ang = Math.PI / 2 - ((s - l_top) / l_arc) * Math.PI;
    z = half_len + Math.cos(ang) * radius;
    y = Math.sin(ang) * radius;
    rot_x = Math.PI / 2 - ang;
  } else if (s < 2 * l_top + l_arc) {
    // Tramo inferior hacia -Z
    z = half_len - (s - l_top - l_arc);
    y = -radius;
    rot_x = Math.PI;
  } else {
    // Semicírculo trasero (-Z) subiendo
    const ang = -Math.PI / 2 - ((s - 2 * l_top - l_arc) / l_arc) * Math.PI;
    z = -half_len + Math.cos(ang) * radius;
    y = Math.sin(ang) * radius;
    rot_x = Math.PI / 2 - ang;
  }

  mesh.position.set(0, y, z);
  mesh.rotation.set(rot_x, 0, 0);
}

export function createExcavatorModel(THREE) {
  const root = new THREE.Group();
  root.name = "Excavator3000Root";

  const geometrias_dispose = [];
  const materiales_dispose = [];
  const texturas_dispose = [];

  const reg_geom = (g) => {
    geometrias_dispose.push(g);
    return g;
  };
  const reg_mat = (m) => {
    materiales_dispose.push(m);
    return m;
  };
  const reg_tex = (t) => {
    texturas_dispose.push(t);
    return t;
  };

  // Texturas procedurales de calcomanía
  const tex_970 = reg_tex(new THREE.CanvasTexture(crear_textura_calcomania("970", "HD-1/64")));
  tex_970.colorSpace = THREE.SRGBColorSpace;
  tex_970.anisotropy = 4;

  const tex_truck = reg_tex(
    new THREE.CanvasTexture(crear_textura_calcomania("TRUCK", "3000", { es_boom: true }))
  );
  tex_truck.colorSpace = THREE.SRGBColorSpace;
  tex_truck.anisotropy = 4;

  // Materiales PBR inspirados en el modelo físico
  const mat_amarillo = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0xe39d24, roughness: 0.33, metalness: 0.14 })
  );
  const mat_blanco_cabina = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0xeeede7, roughness: 0.28, metalness: 0.06 })
  );
  const mat_vidrio = reg_mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x131922,
      roughness: 0.08,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08
    })
  );
  const mat_negro = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.76, metalness: 0.20 })
  );
  const mat_goma_oruga = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.88, metalness: 0.08 })
  );
  const mat_acero = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x6f7784, roughness: 0.38, metalness: 0.76 })
  );
  const mat_cromo = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0xe4ebf2, roughness: 0.10, metalness: 0.96 })
  );
  const mat_calcomania_970 = reg_mat(
    new THREE.MeshStandardMaterial({ map: tex_970, roughness: 0.36, metalness: 0.12 })
  );
  const mat_calcomania_truck = reg_mat(
    new THREE.MeshStandardMaterial({ map: tex_truck, roughness: 0.36, metalness: 0.12 })
  );
  const mat_interior = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x2c303a, roughness: 0.8, metalness: 0.1 })
  );
  const mat_foco_led = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffe49e,
      emissiveIntensity: 2.2,
      roughness: 0.15
    })
  );
  const mat_baliza = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0xffa31a,
      emissive: 0xff8800,
      emissiveIntensity: 0.8,
      roughness: 0.2
    })
  );
  const mat_luz_trasera = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0xff2b2b,
      emissive: 0xaa1111,
      emissiveIntensity: 0.5,
      roughness: 0.25
    })
  );
  const mat_haz_luz = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0xffe9a6,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  const mat_polvo = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0x9b8b73,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    })
  );
  const mat_onda_sonido = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0xffc233,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );

  // =========================================================================
  // 1. CHASIS INFERIOR Y ORUGAS ARTICULADAS
  // =========================================================================
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  // Puente central en H + pedestal de giro
  const viga_x = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(1.52, 0.20, 0.46)), mat_negro);
  viga_x.position.set(0, 0.34, 0);
  viga_x.castShadow = true;
  viga_x.receiveShadow = true;
  chassisGroup.add(viga_x);

  const centro_chasis = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.76, 0.26, 0.82)), mat_negro);
  centro_chasis.position.set(0, 0.36, 0);
  centro_chasis.castShadow = true;
  chassisGroup.add(centro_chasis);

  const anillo_giro = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.46, 0.50, 0.18, 28)), mat_acero);
  anillo_giro.position.set(0, 0.56, 0);
  anillo_giro.castShadow = true;
  chassisGroup.add(anillo_giro);

  const corona_dentada = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.51, 0.51, 0.06, 20)), mat_negro);
  corona_dentada.position.set(0, 0.62, 0);
  chassisGroup.add(corona_dentada);

  const HALF_LEN = 0.72;
  const TRACK_R = 0.245;
  const TRACK_SHOE_R = 0.255;
  const NUM_SHOES = 28;

  const geom_bastidor = reg_geom(crear_geometria_estadio(THREE, HALF_LEN, TRACK_R * 0.78, 0.26));
  const geom_rodillo_grande = reg_geom(new THREE.CylinderGeometry(0.20, 0.20, 0.30, 20));
  const geom_rodillo_chico = reg_geom(new THREE.CylinderGeometry(0.085, 0.085, 0.28, 12));
  const geom_tapa_rueda = reg_geom(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 14));
  const geom_zapata = reg_geom(new THREE.BoxGeometry(0.36, 0.038, 0.135));
  const geom_garra = reg_geom(new THREE.BoxGeometry(0.35, 0.022, 0.028));

  const construir_oruga = (lado_x) => {
    const oruga = new THREE.Group();
    oruga.position.set(lado_x, 0.275, 0);
    chassisGroup.add(oruga);

    const bastidor = new THREE.Mesh(geom_bastidor, mat_negro);
    bastidor.rotation.y = -Math.PI / 2;
    bastidor.castShadow = true;
    bastidor.receiveShadow = true;
    oruga.add(bastidor);

    // Rueda guía delantera (+Z) y rueda motriz trasera (-Z)
    const rueda_del = new THREE.Group();
    rueda_del.position.set(0, 0, HALF_LEN);
    const cyl_del = new THREE.Mesh(geom_rodillo_grande, mat_acero);
    cyl_del.rotation.z = Math.PI / 2;
    cyl_del.castShadow = true;
    const tapa_del = new THREE.Mesh(geom_tapa_rueda, mat_negro);
    tapa_del.rotation.z = Math.PI / 2;
    rueda_del.add(cyl_del, tapa_del);
    oruga.add(rueda_del);

    const rueda_tras = new THREE.Group();
    rueda_tras.position.set(0, 0, -HALF_LEN);
    const cyl_tras = new THREE.Mesh(geom_rodillo_grande, mat_acero);
    cyl_tras.rotation.z = Math.PI / 2;
    cyl_tras.castShadow = true;
    const tapa_tras = new THREE.Mesh(geom_tapa_rueda, mat_negro);
    tapa_tras.rotation.z = Math.PI / 2;
    rueda_tras.add(cyl_tras, tapa_tras);
    oruga.add(rueda_tras);

    // Rodillos inferiores y superiores
    for (let i = -2; i <= 2; i++) {
      const rod = new THREE.Mesh(geom_rodillo_chico, mat_acero);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, -0.145, i * 0.24);
      oruga.add(rod);
    }
    for (const zp of [-0.30, 0.30]) {
      const sup = new THREE.Mesh(geom_rodillo_chico, mat_negro);
      sup.rotation.z = Math.PI / 2;
      sup.position.set(0, 0.145, zp);
      oruga.add(sup);
    }

    // 28 zapatas articuladas de la oruga
    const shoes = [];
    for (let i = 0; i < NUM_SHOES; i++) {
      const g_shoe = new THREE.Group();
      const base_shoe = new THREE.Mesh(geom_zapata, mat_goma_oruga);
      base_shoe.castShadow = true;
      base_shoe.receiveShadow = true;
      const garra = new THREE.Mesh(geom_garra, mat_negro);
      garra.position.set(0, 0.022, 0);
      g_shoe.add(base_shoe, garra);
      posicionar_zapata_estadio(g_shoe, i / NUM_SHOES, HALF_LEN, TRACK_SHOE_R);
      oruga.add(g_shoe);
      shoes.push(g_shoe);
    }

    return { rueda_del, rueda_tras, shoes };
  };

  const oruga_izq = construir_oruga(0.74);
  const oruga_der = construir_oruga(-0.74);

  // =========================================================================
  // 2. TORRETA SUPERIOR ROTATORIA + CABINA BLANCA + MOTOR "970"
  // =========================================================================
  const turretPivot = new THREE.Group();
  turretPivot.position.set(0, 0.66, 0);
  root.add(turretPivot);

  const turretSpring = new THREE.Group();
  turretPivot.add(turretSpring);

  // Plataforma giratoria base
  const plataforma = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(1.30, 0.14, 1.84)), mat_negro);
  plataforma.position.set(0, 0.08, -0.14);
  plataforma.castShadow = true;
  plataforma.receiveShadow = true;
  turretSpring.add(plataforma);

  // Compartimiento de motor trasero inclinado + contrapeso
  const capot_motor = new THREE.Mesh(
    reg_geom(
      crear_geometria_extruida(
        THREE,
        [
          [-1.08, 0.14],
          [0.06, 0.14],
          [0.06, 0.74],
          [-0.86, 0.74],
          [-1.12, 0.56],
          [-1.14, 0.24]
        ],
        1.24,
        0.02
      )
    ),
    mat_amarillo
  );
  capot_motor.rotation.y = -Math.PI / 2;
  capot_motor.castShadow = true;
  capot_motor.receiveShadow = true;
  turretSpring.add(capot_motor);

  // Tapa superior negra ventilada y tubo de escape
  const rejilla_top = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.92, 0.06, 0.72)), mat_negro);
  rejilla_top.position.set(0, 0.76, -0.46);
  turretSpring.add(rejilla_top);

  const escape = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.032, 0.04, 0.24, 10)), mat_acero);
  escape.position.set(-0.34, 0.86, -0.58);
  escape.rotation.x = -0.18;
  escape.castShadow = true;
  turretSpring.add(escape);

  // Placas laterales con calcomanía "970"
  const placa_geo = reg_geom(new THREE.BoxGeometry(0.025, 0.44, 0.88));
  const placa_izq = new THREE.Mesh(placa_geo, mat_calcomania_970);
  placa_izq.position.set(0.625, 0.44, -0.44);
  turretSpring.add(placa_izq);

  const placa_der = new THREE.Mesh(placa_geo, mat_calcomania_970);
  placa_der.position.set(-0.625, 0.44, -0.44);
  placa_der.rotation.y = Math.PI;
  turretSpring.add(placa_der);

  // Bumper y luces traseras
  const bumper_tras = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(1.22, 0.14, 0.10)), mat_negro);
  bumper_tras.position.set(0, 0.24, -1.12);
  turretSpring.add(bumper_tras);

  const luz_tras_izq = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.14, 0.08, 0.04)), mat_luz_trasera);
  luz_tras_izq.position.set(0.42, 0.42, -1.14);
  const luz_tras_der = luz_tras_izq.clone();
  luz_tras_der.position.x = -0.42;
  turretSpring.add(luz_tras_izq, luz_tras_der);

  // Baliza de advertencia en techo motor
  const baliza = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.045, 0.055, 0.10, 12)), mat_baliza);
  baliza.position.set(-0.24, 0.84, -0.84);
  turretSpring.add(baliza);

  // Cubierta derecha delantera (junto a la cabina blanca)
  const lateral_derecho = new THREE.Mesh(
    reg_geom(
      crear_geometria_extruida(
        THREE,
        [
          [0.02, 0.14],
          [0.74, 0.14],
          [0.74, 0.48],
          [0.02, 0.64]
        ],
        0.54,
        0.015
      )
    ),
    mat_amarillo
  );
  lateral_derecho.rotation.y = -Math.PI / 2;
  lateral_derecho.position.set(-0.34, 0, 0);
  lateral_derecho.castShadow = true;
  turretSpring.add(lateral_derecho);

  // CABINA BLANCA DEL OPERADOR (lado izquierdo delantero: x = +0.34, z = +0.26)
  const cabGroup = new THREE.Group();
  cabGroup.position.set(0.32, 0.15, 0.28);
  turretSpring.add(cabGroup);

  const cab_base = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.62, 0.28, 0.78)), mat_blanco_cabina);
  cab_base.position.set(0, 0.14, 0);
  cab_base.castShadow = true;
  cabGroup.add(cab_base);

  // Cristalera oscura ligeramente remetida
  const cab_glass = new THREE.Mesh(
    reg_geom(
      crear_geometria_extruida(
        THREE,
        [
          [-0.35, 0.26],
          [0.37, 0.26],
          [0.24, 0.90],
          [-0.35, 0.90]
        ],
        0.54,
        0.008
      )
    ),
    mat_vidrio
  );
  cab_glass.rotation.y = -Math.PI / 2;
  cabGroup.add(cab_glass);

  // Asiento y palancas visibles dentro de cabina
  const asiento = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.26, 0.34, 0.22)), mat_interior);
  asiento.position.set(0, 0.44, -0.08);
  cabGroup.add(asiento);

  // Pilares blancos del marco de cabina
  const pilar_geo = reg_geom(new THREE.BoxGeometry(0.055, 0.68, 0.055));
  const p_ti = new THREE.Mesh(pilar_geo, mat_blanco_cabina);
  p_ti.position.set(0.28, 0.59, -0.35);
  const p_td = new THREE.Mesh(pilar_geo, mat_blanco_cabina);
  p_td.position.set(-0.28, 0.59, -0.35);

  const p_di = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.055, 0.70, 0.055)), mat_blanco_cabina);
  p_di.position.set(0.28, 0.58, 0.31);
  p_di.rotation.x = -0.20;
  const p_dd = p_di.clone();
  p_dd.position.x = -0.28;
  cabGroup.add(p_ti, p_td, p_di, p_dd);

  // Techo blanco + visera negra
  const techo_blanco = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.64, 0.075, 0.68)), mat_blanco_cabina);
  techo_blanco.position.set(0, 0.93, -0.04);
  techo_blanco.castShadow = true;
  const techo_negro = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.54, 0.025, 0.56)), mat_negro);
  techo_negro.position.set(0, 0.97, -0.04);
  cabGroup.add(techo_blanco, techo_negro);

  // Foco de trabajo LED frontal en la cabina
  const carcasa_led = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.14, 0.08, 0.08)), mat_negro);
  carcasa_led.position.set(0, 0.93, 0.31);
  const lente_led = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.10, 0.05, 0.02)), mat_foco_led);
  lente_led.position.set(0, 0.93, 0.355);
  cabGroup.add(carcasa_led, lente_led);

  const spot_led = new THREE.SpotLight(0xffe7a8, 16, 12, Math.PI / 5, 0.45, 1.4);
  spot_led.position.set(0, 0.93, 0.36);
  const spot_target = new THREE.Object3D();
  spot_target.position.set(0, -0.8, 3.6);
  cabGroup.add(spot_led, spot_target);
  spot_led.target = spot_target;

  const haz_luz = new THREE.Mesh(
    reg_geom(new THREE.ConeGeometry(0.85, 2.8, 18, 1, true)),
    mat_haz_luz
  );
  haz_luz.rotation.x = -Math.PI / 2 - 0.36;
  haz_luz.position.set(0, 0.44, 1.55);
  cabGroup.add(haz_luz);

  // Ondas expansivas para SONIDO (código 10)
  const ondas_sonido = [];
  const geom_onda = reg_geom(new THREE.RingGeometry(0.18, 0.24, 28));
  for (let i = 0; i < 2; i++) {
    const onda = new THREE.Mesh(geom_onda, mat_onda_sonido.clone());
    materiales_dispose.push(onda.material);
    onda.rotation.x = -Math.PI / 2;
    onda.position.set(0, 1.15, 0);
    onda.visible = false;
    turretSpring.add(onda);
    ondas_sonido.push(onda);
  }

  // =========================================================================
  // 3. BRAZO ARTICULADO DE 3 ESLABONES (BOOM + STICK + BUCKET)
  // =========================================================================
  const boomPivot = new THREE.Group();
  boomPivot.position.set(-0.22, 0.44, 0.54);
  turretSpring.add(boomPivot);

  // Pluma principal curvada (Boom)
  const boom_perfil = [
    [-0.14, -0.14],
    [0.14, -0.14],
    [0.98, 0.98],
    [2.12, 0.78],
    [2.14, 0.96],
    [1.04, 1.32],
    [0.84, 1.32],
    [-0.16, 0.14]
  ];
  const mesh_boom = new THREE.Mesh(
    reg_geom(crear_geometria_extruida(THREE, boom_perfil, 0.22, 0.015)),
    mat_amarillo
  );
  mesh_boom.rotation.y = -Math.PI / 2;
  mesh_boom.castShadow = true;
  mesh_boom.receiveShadow = true;
  boomPivot.add(mesh_boom);

  // Calcomanía lateral "TRUCK" sobre la pluma
  const decal_boom_geo = reg_geom(new THREE.BoxGeometry(0.018, 0.15, 0.78));
  const decal_boom_i = new THREE.Mesh(decal_boom_geo, mat_calcomania_truck);
  decal_boom_i.position.set(0.118, 1.00, 1.34);
  decal_boom_i.rotation.x = 0.24;
  const decal_boom_d = new THREE.Mesh(decal_boom_geo, mat_calcomania_truck);
  decal_boom_d.position.set(-0.118, 1.00, 1.34);
  decal_boom_d.rotation.set(0.24, Math.PI, 0);
  boomPivot.add(decal_boom_i, decal_boom_d);

  // Pasadores metálicos en articulaciones
  const pin_boom = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.065, 0.065, 0.30, 12)), mat_acero);
  pin_boom.rotation.z = Math.PI / 2;
  boomPivot.add(pin_boom);

  // Antebrazo (Stick)
  const stickPivot = new THREE.Group();
  stickPivot.position.set(0, 0.88, 2.04);
  boomPivot.add(stickPivot);

  const stick_perfil = [
    [-0.11, 0.36],
    [0.10, 0.34],
    [0.11, -1.22],
    [-0.08, -1.22],
    [-0.17, 0.08]
  ];
  const mesh_stick = new THREE.Mesh(
    reg_geom(crear_geometria_extruida(THREE, stick_perfil, 0.18, 0.012)),
    mat_amarillo
  );
  mesh_stick.rotation.y = -Math.PI / 2;
  mesh_stick.castShadow = true;
  mesh_stick.receiveShadow = true;
  stickPivot.add(mesh_stick);

  const pin_stick = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12)), mat_acero);
  pin_stick.rotation.z = Math.PI / 2;
  stickPivot.add(pin_stick);

  // Cucharón / Pala (Bucket) con 5 dientes metálicos
  const bucketPivot = new THREE.Group();
  bucketPivot.position.set(0, -1.16, 0);
  stickPivot.add(bucketPivot);

  const bucket_perfil = [
    [-0.08, 0.12],
    [0.24, 0.10],
    [0.22, -0.06],
    [0.02, -0.32],
    [-0.36, -0.26],
    [-0.34, -0.02],
    [-0.14, 0.04]
  ];
  const mesh_bucket = new THREE.Mesh(
    reg_geom(crear_geometria_extruida(THREE, bucket_perfil, 0.36, 0.01)),
    mat_acero
  );
  mesh_bucket.rotation.y = -Math.PI / 2;
  mesh_bucket.castShadow = true;
  mesh_bucket.receiveShadow = true;
  bucketPivot.add(mesh_bucket);

  // Labio inferior y 5 dientes de excavación
  const labio = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.38, 0.045, 0.14)), mat_negro);
  labio.position.set(0, -0.27, -0.32);
  labio.rotation.x = 0.25;
  bucketPivot.add(labio);

  const geom_diente = reg_geom(new THREE.ConeGeometry(0.028, 0.11, 6));
  for (let i = -2; i <= 2; i++) {
    const diente = new THREE.Mesh(geom_diente, mat_cromo);
    diente.position.set(i * 0.075, -0.29, -0.41);
    diente.rotation.x = -Math.PI / 2 + 0.25;
    diente.castShadow = true;
    bucketPivot.add(diente);
  }

  const pin_bucket = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 12)), mat_acero);
  pin_bucket.rotation.z = Math.PI / 2;
  bucketPivot.add(pin_bucket);

  // =========================================================================
  // 4. 4 PISTONES HIDRÁULICOS ARTICULADOS EN TIEMPO REAL
  // =========================================================================
  const crear_par_piston = (largo_camisa, largo_vastago, radio = 0.042) => {
    const camisa_group = new THREE.Group();
    const m_camisa = new THREE.Mesh(
      reg_geom(new THREE.CylinderGeometry(radio, radio, largo_camisa, 12)),
      mat_negro
    );
    m_camisa.rotation.x = Math.PI / 2;
    m_camisa.position.z = largo_camisa / 2;
    m_camisa.castShadow = true;
    camisa_group.add(m_camisa);
    turretSpring.add(camisa_group);

    const vastago_group = new THREE.Group();
    const m_vastago = new THREE.Mesh(
      reg_geom(new THREE.CylinderGeometry(radio * 0.56, radio * 0.56, largo_vastago, 12)),
      mat_cromo
    );
    m_vastago.rotation.x = Math.PI / 2;
    m_vastago.position.z = largo_vastago / 2;
    vastago_group.add(m_vastago);
    turretSpring.add(vastago_group);

    return { camisa_group, vastago_group };
  };

  // Anclajes exactos en los grupos padre/hijo
  const crear_ancla = (parent, x, y, z) => {
    const obj = new THREE.Object3D();
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  };

  const pistones = [
    // Pistón izquierdo del boom
    {
      a: crear_ancla(turretSpring, -0.09, 0.24, 0.72),
      b: crear_ancla(boomPivot, 0.13, 0.58, 0.90),
      visual: crear_par_piston(0.72, 0.76, 0.040)
    },
    // Pistón derecho del boom
    {
      a: crear_ancla(turretSpring, -0.35, 0.24, 0.72),
      b: crear_ancla(boomPivot, -0.13, 0.58, 0.90),
      visual: crear_par_piston(0.72, 0.76, 0.040)
    },
    // Pistón superior del antebrazo (Stick)
    {
      a: crear_ancla(boomPivot, 0, 1.30, 0.88),
      b: crear_ancla(stickPivot, 0, 0.34, -0.14),
      visual: crear_par_piston(0.66, 0.70, 0.038)
    },
    // Pistón frontal del cucharón (Bucket)
    {
      a: crear_ancla(stickPivot, 0, -0.18, 0.16),
      b: crear_ancla(bucketPivot, 0, 0.10, 0.24),
      visual: crear_par_piston(0.60, 0.64, 0.032)
    }
  ];

  // =========================================================================
  // 5. POLVO EN ORUGAS (POOL LIGERO)
  // =========================================================================
  const dust_group = new THREE.Group();
  const dust_pool = [];
  const geom_polvo = reg_geom(new THREE.SphereGeometry(0.11, 8, 8));
  for (let i = 0; i < 14; i++) {
    const mesh = new THREE.Mesh(geom_polvo, mat_polvo.clone());
    materiales_dispose.push(mesh.material);
    mesh.visible = false;
    dust_group.add(mesh);
    dust_pool.push({
      mesh,
      life: 0,
      max_life: 0.7,
      vx: 0,
      vy: 0,
      vz: 0
    });
  }
  let dust_timer = 0;
  let dust_cursor = 0;

  // Vectores temporales reutilizables (cero allocs por frame)
  const v_world_a = new THREE.Vector3();
  const v_world_b = new THREE.Vector3();
  const v_local_a = new THREE.Vector3();
  const v_local_b = new THREE.Vector3();
  const v_dir = new THREE.Vector3();
  const Z_AXIS = new THREE.Vector3(0, 0, 1);

  function actualizar_pistones() {
    for (const p of pistones) {
      p.a.getWorldPosition(v_world_a);
      p.b.getWorldPosition(v_world_b);
      v_local_a.copy(v_world_a);
      v_local_b.copy(v_world_b);
      turretSpring.worldToLocal(v_local_a);
      turretSpring.worldToLocal(v_local_b);

      v_dir.copy(v_local_b).sub(v_local_a);
      if (v_dir.lengthSq() < 1e-6) continue;
      v_dir.normalize();

      p.visual.camisa_group.position.copy(v_local_a);
      p.visual.camisa_group.quaternion.setFromUnitVectors(Z_AXIS, v_dir);

      p.visual.vastago_group.position.copy(v_local_b);
      v_dir.negate();
      p.visual.vastago_group.quaternion.setFromUnitVectors(Z_AXIS, v_dir);
    }
  }

  function actualizar_polvo(snapshot, dt) {
    const actividad = Math.abs(snapshot.trackSpeedL) + Math.abs(snapshot.trackSpeedR);
    if (actividad > 0.25) {
      dust_timer += dt * actividad;
      if (dust_timer > 0.22) {
        dust_timer = 0;
        const p = dust_pool[dust_cursor];
        dust_cursor = (dust_cursor + 1) % dust_pool.length;
        const side = dust_cursor % 2 === 0 ? 0.74 : -0.74;
        const dir_sign = snapshot.linearVel < 0 ? 1 : -1;
        const local_x = side + (Math.random() - 0.5) * 0.18;
        const local_z = dir_sign * 0.9 + (Math.random() - 0.5) * 0.25;
        const sin_y = Math.sin(snapshot.yaw);
        const cos_y = Math.cos(snapshot.yaw);

        p.mesh.position.set(
          snapshot.x + local_x * cos_y + local_z * sin_y,
          0.10,
          snapshot.z - local_x * sin_y + local_z * cos_y
        );
        p.vx = (Math.random() - 0.5) * 0.35;
        p.vy = 0.28 + Math.random() * 0.25;
        p.vz = (Math.random() - 0.5) * 0.35;
        p.life = p.max_life;
        p.mesh.visible = true;
      }
    }

    for (const p of dust_pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const alpha = p.life / p.max_life;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const escala = 0.7 + (1 - alpha) * 1.4;
      p.mesh.scale.setScalar(escala);
      p.mesh.material.opacity = alpha * 0.42;
    }
  }

  function update(snapshot, dt, elapsed_s) {
    // 1. Chasis (posición y rumbo)
    root.position.set(snapshot.x, 0, snapshot.z);
    root.rotation.y = snapshot.yaw;

    // 2. Orugas y ruedas
    const wheel_ang_l = snapshot.trackPhaseL / 0.22;
    const wheel_ang_r = snapshot.trackPhaseR / 0.22;
    oruga_izq.rueda_del.rotation.x = wheel_ang_l;
    oruga_izq.rueda_tras.rotation.x = wheel_ang_l;
    oruga_der.rueda_del.rotation.x = wheel_ang_r;
    oruga_der.rueda_tras.rotation.x = wheel_ang_r;

    const phase_norm_l = snapshot.trackPhaseL / (2 * HALF_LEN * 2 + 2 * Math.PI * TRACK_SHOE_R);
    const phase_norm_r = snapshot.trackPhaseR / (2 * HALF_LEN * 2 + 2 * Math.PI * TRACK_SHOE_R);
    for (let i = 0; i < NUM_SHOES; i++) {
      posicionar_zapata_estadio(oruga_izq.shoes[i], i / NUM_SHOES + phase_norm_l, HALF_LEN, TRACK_SHOE_R);
      posicionar_zapata_estadio(oruga_der.shoes[i], i / NUM_SHOES + phase_norm_r, HALF_LEN, TRACK_SHOE_R);
    }

    // 3. Torreta y micro-suspensión + vibración sutil del motor
    turretPivot.rotation.y = snapshot.turretYaw;
    const vib = snapshot.en_movimiento ? Math.sin(elapsed_s * 34) * 0.004 : Math.sin(elapsed_s * 12) * 0.0012;
    turretSpring.rotation.x = snapshot.pitchSpring + vib;
    turretSpring.rotation.z = snapshot.rollSpring;

    // 4. Brazo articulado de 3 eslabones
    boomPivot.rotation.x = snapshot.boomAngle;
    stickPivot.rotation.x = snapshot.stickAngle;
    bucketPivot.rotation.x = snapshot.bucketAngle;

    // 5. Luz LED frontal, luces traseras y baliza
    const led_on = Boolean(snapshot.ledOn);
    spot_led.visible = led_on;
    haz_luz.visible = led_on;
    mat_foco_led.emissiveIntensity = led_on ? 2.4 : 0.05;
    mat_foco_led.color.setHex(led_on ? 0xfff8dc : 0x555860);

    const reversa = snapshot.linearVel < -0.1;
    mat_luz_trasera.emissiveIntensity = reversa ? 2.4 : (led_on ? 0.8 : 0.15);

    const pulso_baliza = snapshot.en_movimiento
      ? 0.6 + 1.8 * (0.5 + 0.5 * Math.sin(elapsed_s * 9))
      : 0.45;
    mat_baliza.emissiveIntensity = pulso_baliza;

    // 6. Ondas visuales de bocina/sonido
    if (snapshot.hornPulse > 0) {
      ondas_sonido.forEach((onda, idx) => {
        const fase = (1 - snapshot.hornPulse + idx * 0.35) % 1;
        onda.visible = true;
        const s = 1 + fase * 5.2;
        onda.scale.set(s, s, 1);
        onda.material.opacity = Math.max(0, (1 - fase) * 0.72 * snapshot.hornPulse);
      });
    } else {
      ondas_sonido.forEach((onda) => {
        onda.visible = false;
      });
    }

    // 7. Matrices del mundo y pistones hidráulicos
    root.updateMatrixWorld(true);
    actualizar_pistones();
    actualizar_polvo(snapshot, dt);
  }

  function dispose() {
    geometrias_dispose.forEach((g) => g.dispose());
    materiales_dispose.forEach((m) => m.dispose());
    texturas_dispose.forEach((t) => t.dispose());
  }

  // Sincroniza pistones desde el frame 0
  root.updateMatrixWorld(true);
  actualizar_pistones();

  return {
    root,
    dustGroup: dust_group,
    update,
    dispose
  };
}

/**
 * Modelo 3D procedural detallado de la excavadora RC 1/64 "Excavator 3000 / 970" (Three.js).
 * Incluye detalles fieles a las fotografías de referencia: jaula FOPS y luz LED superior en cabina blanca,
 * cubierta trasera gris carbón con ventilación y pasamanos tubulares, calcomanías "970 TOP" y "TRUCK",
 * chasis de orugas con 3 rebajes laterales, 28 zapatas articuladas, eslabón H del cucharón,
 * 4 pistones hidráulicos reales, ondas visuales de sonido y flechas de dirección en piso.
 */

function crear_textura_calcomania_970(es_derecha = false) {
  const ancho = 512;
  const alto = 256;
  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#e29b22";
  ctx.fillRect(0, 0, ancho, alto);

  // Franja horizontal gris oscuro superior e inferior
  ctx.fillStyle = "#353942";
  ctx.fillRect(0, 28, ancho - 22, 16);
  ctx.fillRect(0, alto - 34, ancho - 16, 16);

  // Borde redondeado trasero de rejilla
  ctx.fillStyle = "#22252c";
  if (es_derecha) {
    // Malla tipo diamante en lado derecho
    ctx.beginPath();
    ctx.roundRect(ancho - 154, 62, 126, 130, 16);
    ctx.fill();
    ctx.strokeStyle = "#484d58";
    ctx.lineWidth = 3;
    for (let x = ancho - 146; x < ancho - 34; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 66);
      ctx.lineTo(x + 28, 188);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 28, 66);
      ctx.lineTo(x, 188);
      ctx.stroke();
    }
  } else {
    // Rejillas verticales en lado izquierdo
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(ancho - 135 + i * 24, 68, 12, 120);
    }
  }

  // Triángulo de advertencia
  ctx.strokeStyle = "#24272e";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(276, 86);
  ctx.lineTo(298, 126);
  ctx.lineTo(254, 126);
  ctx.closePath();
  ctx.stroke();

  // "970" y "TOP" en negro industrial
  ctx.fillStyle = "#1a1c21";
  ctx.font = "900 92px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText("970", 26, 114);

  ctx.fillStyle = "#252830";
  ctx.font = "800 24px monospace";
  ctx.fillText("TOP", 118, 168);

  return canvas;
}

function crear_textura_truck_stick() {
  const ancho = 512;
  const alto = 160;
  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#e29b22";
  ctx.fillRect(0, 0, ancho, alto);

  // Pequeño texto superior
  ctx.fillStyle = "#23262d";
  ctx.font = "800 18px system-ui, sans-serif";
  ctx.fillText("SUPER POWER", 104, 34);

  // "T" en rojo intenso y "RUCK" en negro industrial
  ctx.fillStyle = "#b81d18";
  ctx.font = "900 84px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText("T", 68, 92);

  ctx.fillStyle = "#191c22";
  ctx.fillText("RUCK", 122, 92);

  return canvas;
}

function crear_textura_bastidor_oruga() {
  const ancho = 512;
  const alto = 128;
  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#343840";
  ctx.fillRect(0, 0, ancho, alto);

  // Tres rebajes rectangulares característicos del chasis 970
  ctx.fillStyle = "#1f2228";
  const slots = [132, 224, 316];
  for (const sx of slots) {
    ctx.fillRect(sx, 32, 64, 64);
    ctx.strokeStyle = "#4d525e";
    ctx.lineWidth = 4;
    ctx.strokeRect(sx, 32, 64, 64);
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
    curveSegments: 14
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
    curveSegments: 18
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
    z = -half_len + s;
    y = radius;
    rot_x = 0;
  } else if (s < l_top + l_arc) {
    const ang = Math.PI / 2 - ((s - l_top) / l_arc) * Math.PI;
    z = half_len + Math.cos(ang) * radius;
    y = Math.sin(ang) * radius;
    rot_x = Math.PI / 2 - ang;
  } else if (s < 2 * l_top + l_arc) {
    z = half_len - (s - l_top - l_arc);
    y = -radius;
    rot_x = Math.PI;
  } else {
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
  root.name = "excavator_root";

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

  // Texturas procedurales basadas en las fotos 970 TOP / TRUCK
  const tex_970_izq = reg_tex(new THREE.CanvasTexture(crear_textura_calcomania_970(false)));
  tex_970_izq.colorSpace = THREE.SRGBColorSpace;
  tex_970_izq.anisotropy = 4;

  const tex_970_der = reg_tex(new THREE.CanvasTexture(crear_textura_calcomania_970(true)));
  tex_970_der.colorSpace = THREE.SRGBColorSpace;
  tex_970_der.anisotropy = 4;

  const tex_truck = reg_tex(new THREE.CanvasTexture(crear_textura_truck_stick()));
  tex_truck.colorSpace = THREE.SRGBColorSpace;
  tex_truck.anisotropy = 4;

  const tex_bastidor = reg_tex(new THREE.CanvasTexture(crear_textura_bastidor_oruga()));
  tex_bastidor.colorSpace = THREE.SRGBColorSpace;

  // Materiales PBR refinados
  const mat_amarillo = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0xe29b22, roughness: 0.32, metalness: 0.14 })
  );
  const mat_blanco_cabina = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0xf1f0eb, roughness: 0.28, metalness: 0.05 })
  );
  const mat_vidrio = reg_mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x151b24,
      roughness: 0.07,
      metalness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08
    })
  );
  const mat_gris_oscuro = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.62, metalness: 0.22 })
  );
  const mat_negro = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x1f2228, roughness: 0.78, metalness: 0.16 })
  );
  const mat_goma_oruga = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.88, metalness: 0.06 })
  );
  const mat_acero = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x767f8d, roughness: 0.34, metalness: 0.78 })
  );
  const mat_cromo = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0xe7edf5, roughness: 0.10, metalness: 0.96 })
  );
  const mat_bastidor_placa = reg_mat(
    new THREE.MeshStandardMaterial({ map: tex_bastidor, roughness: 0.65, metalness: 0.18 })
  );
  const mat_calcomania_izq = reg_mat(
    new THREE.MeshStandardMaterial({ map: tex_970_izq, roughness: 0.34, metalness: 0.12 })
  );
  const mat_calcomania_der = reg_mat(
    new THREE.MeshStandardMaterial({ map: tex_970_der, roughness: 0.34, metalness: 0.12 })
  );
  const mat_calcomania_truck = reg_mat(
    new THREE.MeshStandardMaterial({ map: tex_truck, roughness: 0.34, metalness: 0.10 })
  );
  const mat_interior = reg_mat(
    new THREE.MeshStandardMaterial({ color: 0x2a2e37, roughness: 0.82, metalness: 0.10 })
  );
  const mat_foco_led = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffe49e,
      emissiveIntensity: 3.2,
      roughness: 0.12
    })
  );
  const mat_halo_led = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0xffefc2,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    })
  );
  const mat_luz_trasera = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0xff3030,
      emissive: 0xaa1111,
      emissiveIntensity: 0.6,
      roughness: 0.25
    })
  );
  const mat_haz_luz = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0xffe8a3,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  const mat_polvo = reg_mat(
    new THREE.MeshStandardMaterial({
      color: 0xa49279,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    })
  );
  const mat_onda_sonido = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0xffc63b,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  const mat_indicador_piso = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0xffc233,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  const mat_aro_torreta = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0x4cc9ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );

  // =========================================================================
  // 1. CHASIS INFERIOR Y ORUGAS ROBUSTAS ("THICK TRACKS")
  // =========================================================================
  const chassisGroup = new THREE.Group();
  chassisGroup.name = "chassis";
  root.add(chassisGroup);

  const viga_x = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(1.52, 0.20, 0.50)), mat_gris_oscuro);
  viga_x.position.set(0, 0.33, 0);
  viga_x.castShadow = true;
  viga_x.receiveShadow = true;
  chassisGroup.add(viga_x);

  const centro_chasis = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.80, 0.26, 0.86)), mat_gris_oscuro);
  centro_chasis.position.set(0, 0.36, 0);
  centro_chasis.castShadow = true;
  chassisGroup.add(centro_chasis);

  const anillo_giro = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.48, 0.52, 0.16, 28)), mat_gris_oscuro);
  anillo_giro.position.set(0, 0.56, 0);
  anillo_giro.castShadow = true;
  chassisGroup.add(anillo_giro);

  const corona_dentada = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.54, 0.54, 0.05, 24)), mat_negro);
  corona_dentada.position.set(0, 0.62, 0);
  chassisGroup.add(corona_dentada);

  // Collar luminoso para rotación de torreta (Cabina Izquierda / Derecha)
  const aro_torreta = new THREE.Mesh(
    reg_geom(new THREE.RingGeometry(0.56, 0.68, 36)),
    mat_aro_torreta
  );
  aro_torreta.rotation.x = -Math.PI / 2;
  aro_torreta.position.set(0, 0.66, 0);
  chassisGroup.add(aro_torreta);

  const HALF_LEN = 0.72;
  const TRACK_R = 0.25;
  const TRACK_SHOE_R = 0.26;
  const NUM_SHOES = 28;

  const geom_bastidor = reg_geom(crear_geometria_estadio(THREE, HALF_LEN, TRACK_R * 0.80, 0.28));
  const geom_placa_rebajes = reg_geom(new THREE.BoxGeometry(0.02, 0.22, 1.38));
  const geom_rodillo_grande = reg_geom(new THREE.CylinderGeometry(0.21, 0.21, 0.32, 22));
  const geom_aro_rueda = reg_geom(new THREE.CylinderGeometry(0.14, 0.14, 0.35, 16));
  const geom_tornillo_rueda = reg_geom(new THREE.CylinderGeometry(0.045, 0.045, 0.38, 10));
  const geom_zapata = reg_geom(new THREE.BoxGeometry(0.40, 0.042, 0.14));
  const geom_garra = reg_geom(new THREE.BoxGeometry(0.39, 0.024, 0.032));

  const construir_oruga = (lado_x, nombre) => {
    const oruga = new THREE.Group();
    oruga.name = nombre;
    oruga.position.set(lado_x, 0.28, 0);
    chassisGroup.add(oruga);

    const bastidor = new THREE.Mesh(geom_bastidor, mat_gris_oscuro);
    bastidor.rotation.y = -Math.PI / 2;
    bastidor.castShadow = true;
    bastidor.receiveShadow = true;
    oruga.add(bastidor);

    // Placa exterior con 3 rebajes rectangulares
    const sign_out = lado_x >= 0 ? 1 : -1;
    const placa_ext = new THREE.Mesh(geom_placa_rebajes, mat_bastidor_placa);
    placa_ext.position.set(sign_out * 0.155, 0, 0);
    oruga.add(placa_ext);

    // Ruedas delantera y trasera con cubo hundido y tornillo
    const crear_rueda = (z_pos) => {
      const rw = new THREE.Group();
      rw.position.set(0, 0, z_pos);
      const cyl = new THREE.Mesh(geom_rodillo_grande, mat_gris_oscuro);
      cyl.rotation.z = Math.PI / 2;
      cyl.castShadow = true;
      const aro = new THREE.Mesh(geom_aro_rueda, mat_negro);
      aro.rotation.z = Math.PI / 2;
      const tornillo = new THREE.Mesh(geom_tornillo_rueda, mat_acero);
      tornillo.rotation.z = Math.PI / 2;
      rw.add(cyl, aro, tornillo);
      oruga.add(rw);
      return rw;
    };

    const rueda_del = crear_rueda(HALF_LEN);
    const rueda_tras = crear_rueda(-HALF_LEN);

    const shoes = [];
    for (let i = 0; i < NUM_SHOES; i++) {
      const g_shoe = new THREE.Group();
      const base_shoe = new THREE.Mesh(geom_zapata, mat_goma_oruga);
      base_shoe.castShadow = true;
      base_shoe.receiveShadow = true;
      const garra = new THREE.Mesh(geom_garra, mat_negro);
      garra.position.set(0, 0.025, 0);
      g_shoe.add(base_shoe, garra);
      posicionar_zapata_estadio(g_shoe, i / NUM_SHOES, HALF_LEN, TRACK_SHOE_R);
      oruga.add(g_shoe);
      shoes.push(g_shoe);
    }

    return { rueda_del, rueda_tras, shoes };
  };

  const oruga_izq = construir_oruga(0.75, "track_left");
  const oruga_der = construir_oruga(-0.75, "track_right");

  // Flechas luminosas en piso para AVANZAR / RETROCEDER / GIROS
  const flechas_piso = new THREE.Group();
  flechas_piso.position.y = 0.025;
  chassisGroup.add(flechas_piso);

  const shape_flecha = new THREE.Shape();
  shape_flecha.moveTo(0, 0.36);
  shape_flecha.lineTo(0.32, 0.06);
  shape_flecha.lineTo(0.16, 0.06);
  shape_flecha.lineTo(0, 0.21);
  shape_flecha.lineTo(-0.16, 0.06);
  shape_flecha.lineTo(-0.32, 0.06);
  shape_flecha.closePath();
  const geom_flecha = reg_geom(new THREE.ShapeGeometry(shape_flecha));

  const lista_flechas = [];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(geom_flecha, mat_indicador_piso.clone());
    materiales_dispose.push(f.material);
    f.rotation.x = -Math.PI / 2;
    f.position.set(0, 0, 1.35 + i * 0.45);
    f.visible = false;
    flechas_piso.add(f);
    lista_flechas.push(f);
  }

  const mat_aro_giro = reg_mat(
    new THREE.MeshBasicMaterial({
      color: 0x38d399,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  const aro_giro_piso = new THREE.Mesh(
    reg_geom(new THREE.RingGeometry(1.28, 1.42, 42)),
    mat_aro_giro
  );
  aro_giro_piso.rotation.x = -Math.PI / 2;
  aro_giro_piso.position.y = 0.02;
  chassisGroup.add(aro_giro_piso);

  // =========================================================================
  // 2. TORRETA SUPERIOR ROTATORIA + CABINA BLANCA CON JAULA FOPS + LED TECHO
  // =========================================================================
  const turretPivot = new THREE.Group();
  turretPivot.name = "turret_pivot";
  turretPivot.position.set(0, 0.66, 0);
  root.add(turretPivot);

  const turretSpring = new THREE.Group();
  turretPivot.add(turretSpring);

  // Faldón inferior gris oscuro alrededor de la torreta
  const faldon = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(1.32, 0.14, 1.92)), mat_gris_oscuro);
  faldon.position.set(0, 0.09, -0.16);
  faldon.castShadow = true;
  faldon.receiveShadow = true;
  turretSpring.add(faldon);

  // Compartimiento trasero amarillo curvado
  const capot_motor = new THREE.Mesh(
    reg_geom(
      crear_geometria_extruida(
        THREE,
        [
          [-1.12, 0.15],
          [0.06, 0.15],
          [0.06, 0.72],
          [-0.84, 0.72],
          [-1.12, 0.56],
          [-1.15, 0.24]
        ],
        1.26,
        0.025
      )
    ),
    mat_amarillo
  );
  capot_motor.rotation.y = -Math.PI / 2;
  capot_motor.castShadow = true;
  capot_motor.receiveShadow = true;
  turretSpring.add(capot_motor);

  // Cubierta superior gris carbón de doble compuerta con rejillas 4x4 (Foto 1)
  const tapa_motor_base = new THREE.Mesh(
    reg_geom(new THREE.BoxGeometry(0.76, 0.11, 0.66)),
    mat_gris_oscuro
  );
  tapa_motor_base.position.set(-0.02, 0.75, -0.50);
  tapa_motor_base.castShadow = true;
  turretSpring.add(tapa_motor_base);

  const linea_compuerta = new THREE.Mesh(
    reg_geom(new THREE.BoxGeometry(0.03, 0.125, 0.64)),
    mat_negro
  );
  linea_compuerta.position.set(-0.02, 0.755, -0.50);
  turretSpring.add(linea_compuerta);

  // Moldeado de ventilas en ambas compuertas del motor
  const vent_geo = reg_geom(new THREE.BoxGeometry(0.22, 0.025, 0.34));
  const vent_i = new THREE.Mesh(vent_geo, mat_negro);
  vent_i.position.set(0.18, 0.805, -0.50);
  const vent_d = new THREE.Mesh(vent_geo, mat_negro);
  vent_d.position.set(-0.22, 0.805, -0.50);
  turretSpring.add(vent_i, vent_d);

  // Pasamanos tubulares laterales en gris oscuro sobre la cubierta trasera (Fotos 1 y 3)
  const construir_pasamanos = (px) => {
    const rail = new THREE.Group();
    const barra = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8)), mat_gris_oscuro);
    barra.rotation.x = Math.PI / 2;
    barra.position.set(px, 0.80, -0.52);
    const poste_a = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.02, 0.02, 0.10, 8)), mat_gris_oscuro);
    poste_a.position.set(px, 0.75, -0.20);
    const poste_b = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.02, 0.02, 0.10, 8)), mat_gris_oscuro);
    poste_b.position.set(px, 0.75, -0.84);
    rail.add(barra, poste_a, poste_b);
    turretSpring.add(rail);
  };
  construir_pasamanos(0.50);
  construir_pasamanos(-0.50);

  // Pequeño escape trasero-izquierdo
  const escape = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.028, 0.036, 0.18, 10)), mat_gris_oscuro);
  escape.position.set(0.16, 0.74, -1.06);
  escape.rotation.x = -0.35;
  turretSpring.add(escape);

  // Placas laterales con calcomanías reales "970 TOP"
  const placa_geo = reg_geom(new THREE.BoxGeometry(0.022, 0.44, 0.94));
  const placa_izq = new THREE.Mesh(placa_geo, mat_calcomania_izq);
  placa_izq.position.set(0.638, 0.44, -0.50);
  turretSpring.add(placa_izq);

  const placa_der = new THREE.Mesh(placa_geo, mat_calcomania_der);
  placa_der.position.set(-0.638, 0.44, -0.50);
  placa_der.rotation.y = Math.PI;
  turretSpring.add(placa_der);

  // Luces traseras de advertencia/reversa
  const luz_tras_izq = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.14, 0.08, 0.04)), mat_luz_trasera);
  luz_tras_izq.position.set(0.42, 0.38, -1.14);
  const luz_tras_der = luz_tras_izq.clone();
  luz_tras_der.position.x = -0.42;
  turretSpring.add(luz_tras_izq, luz_tras_der);

  // Cubierta lateral derecha delantera junto a la cabina blanca
  const lateral_derecho = new THREE.Mesh(
    reg_geom(
      crear_geometria_extruida(
        THREE,
        [
          [0.02, 0.15],
          [0.76, 0.15],
          [0.76, 0.46],
          [0.02, 0.62]
        ],
        0.54,
        0.015
      )
    ),
    mat_amarillo
  );
  lateral_derecho.rotation.y = -Math.PI / 2;
  lateral_derecho.position.set(-0.36, 0, 0);
  lateral_derecho.castShadow = true;
  turretSpring.add(lateral_derecho);

  // CABINA BLANCA CON JAULA FOPS GRIS Y LED DE TECHO (Foto 1 y Foto 2)
  const cabGroup = new THREE.Group();
  cabGroup.name = "cab";
  cabGroup.position.set(0.34, 0.15, 0.30);
  turretSpring.add(cabGroup);

  const cab_base = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.58, 0.28, 0.78)), mat_blanco_cabina);
  cab_base.position.set(0, 0.14, 0);
  cab_base.castShadow = true;
  cabGroup.add(cab_base);

  // Cristalera oscura moldeada
  const cab_glass = new THREE.Mesh(
    reg_geom(
      crear_geometria_extruida(
        THREE,
        [
          [-0.36, 0.25],
          [0.37, 0.25],
          [0.24, 0.88],
          [-0.36, 0.88]
        ],
        0.52,
        0.008
      )
    ),
    mat_vidrio
  );
  cab_glass.rotation.y = -Math.PI / 2;
  cabGroup.add(cab_glass);

  // Interior asiento operador
  const asiento = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.24, 0.34, 0.20)), mat_interior);
  asiento.position.set(0, 0.42, -0.06);
  cabGroup.add(asiento);

  // Pilares blancos del marco (delantero, medio y trasero para dividir la ventana lateral en 2 como la Foto 2)
  const pilar_t = reg_geom(new THREE.BoxGeometry(0.055, 0.66, 0.055));
  const p_ti = new THREE.Mesh(pilar_t, mat_blanco_cabina);
  p_ti.position.set(0.265, 0.58, -0.36);
  const p_td = new THREE.Mesh(pilar_t, mat_blanco_cabina);
  p_td.position.set(-0.265, 0.58, -0.36);

  const p_mi = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.045, 0.64, 0.045)), mat_blanco_cabina);
  p_mi.position.set(0.265, 0.58, -0.14);
  const p_md = p_mi.clone();
  p_md.position.x = -0.265;

  const p_di = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.055, 0.68, 0.055)), mat_blanco_cabina);
  p_di.position.set(0.265, 0.57, 0.305);
  p_di.rotation.x = -0.20;
  const p_dd = p_di.clone();
  p_dd.position.x = -0.265;
  cabGroup.add(p_ti, p_td, p_mi, p_md, p_di, p_dd);

  // Techo blanco base + jaula FOPS gris oscuro ranurada + defensa frontal parabrisas (Fotos 1, 2 y 3)
  const techo_blanco = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.60, 0.06, 0.64)), mat_blanco_cabina);
  techo_blanco.position.set(0, 0.90, -0.04);
  techo_blanco.castShadow = true;
  cabGroup.add(techo_blanco);

  const jaula_marco = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.56, 0.05, 0.60)), mat_gris_oscuro);
  jaula_marco.position.set(0, 0.955, -0.04);
  cabGroup.add(jaula_marco);

  // Listones de la rejilla FOPS superior
  const liston_geo = reg_geom(new THREE.BoxGeometry(0.52, 0.025, 0.045));
  for (const lz of [-0.22, -0.06, 0.10, 0.24]) {
    const liston = new THREE.Mesh(liston_geo, mat_negro);
    liston.position.set(0, 0.985, lz - 0.04);
    cabGroup.add(liston);
  }

  // Defensa frontal protectora frente al parabrisas (Foto 1 y 3)
  const barra_frontal_geo = reg_geom(new THREE.BoxGeometry(0.46, 0.028, 0.028));
  for (const [fy, fz] of [
    [0.84, 0.30],
    [0.72, 0.33],
    [0.60, 0.36]
  ]) {
    const bf = new THREE.Mesh(barra_frontal_geo, mat_gris_oscuro);
    bf.position.set(0, fy, fz);
    cabGroup.add(bf);
  }

  // Foco LED luminoso integrado en el techo de la cabina (Foto 1) + foco frontal
  const led_domo = new THREE.Mesh(reg_geom(new THREE.SphereGeometry(0.062, 14, 10)), mat_foco_led);
  led_domo.position.set(0, 0.99, 0.02);
  cabGroup.add(led_domo);

  const led_halo = new THREE.Mesh(reg_geom(new THREE.SphereGeometry(0.14, 14, 12)), mat_halo_led);
  led_halo.position.set(0, 1.00, 0.02);
  cabGroup.add(led_halo);

  const spot_led = new THREE.SpotLight(0xffe7a8, 20, 12, Math.PI / 4.4, 0.45, 1.3);
  spot_led.position.set(0, 1.00, 0.14);
  const spot_target = new THREE.Object3D();
  spot_target.position.set(0, -0.75, 3.3);
  cabGroup.add(spot_led, spot_target);
  spot_led.target = spot_target;

  const haz_luz = new THREE.Mesh(
    reg_geom(new THREE.ConeGeometry(0.85, 2.7, 18, 1, true)),
    mat_haz_luz
  );
  haz_luz.rotation.x = -Math.PI / 2 - 0.36;
  haz_luz.position.set(0, 0.46, 1.48);
  cabGroup.add(haz_luz);

  // 3 ondas expansivas visibles para SONIDO (código 10)
  const ondas_sonido = [];
  const geom_onda = reg_geom(new THREE.RingGeometry(0.22, 0.31, 32));
  for (let i = 0; i < 3; i++) {
    const onda = new THREE.Mesh(geom_onda, mat_onda_sonido.clone());
    materiales_dispose.push(onda.material);
    onda.rotation.x = -Math.PI / 2;
    onda.position.set(0.18, 1.24 + i * 0.06, 0.15);
    onda.visible = false;
    turretSpring.add(onda);
    ondas_sonido.push(onda);
  }

  // =========================================================================
  // 3. BRAZO ARTICULADO CURVADO + ESLABÓN H + PISTONES HIDRÁULICOS
  // =========================================================================
  const boomPivot = new THREE.Group();
  boomPivot.name = "boom_pivot";
  boomPivot.position.set(-0.22, 0.44, 0.56);
  turretSpring.add(boomPivot);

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

  // Abrazadera/módulo gris oscuro en la zona media del brazo (Fotos 2 y 3)
  const bloque_boom = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.28, 0.14, 0.18)), mat_gris_oscuro);
  bloque_boom.position.set(0, 1.15, 1.35);
  bloque_boom.rotation.x = 0.22;
  boomPivot.add(bloque_boom);

  // Jefe circular moldeado en el codo de la pluma
  const jefe_boom = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.085, 0.085, 0.27, 16)), mat_amarillo);
  jefe_boom.rotation.z = Math.PI / 2;
  jefe_boom.position.set(0, 1.06, 0.94);
  boomPivot.add(jefe_boom);

  const pin_boom = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.055, 0.055, 0.30, 12)), mat_acero);
  pin_boom.rotation.z = Math.PI / 2;
  boomPivot.add(pin_boom);

  // Antebrazo (Stick) con calcomanía "TRUCK" (Fotos 2 y 3)
  const stickPivot = new THREE.Group();
  stickPivot.name = "stick_pivot";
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

  // Calcomanía lateral "TRUCK" en el antebrazo
  const decal_stick_geo = reg_geom(new THREE.BoxGeometry(0.016, 0.64, 0.17));
  const decal_stick_i = new THREE.Mesh(decal_stick_geo, mat_calcomania_truck);
  decal_stick_i.position.set(0.098, -0.42, -0.01);
  decal_stick_i.rotation.x = Math.PI / 2;
  const decal_stick_d = new THREE.Mesh(decal_stick_geo, mat_calcomania_truck);
  decal_stick_d.position.set(-0.098, -0.42, -0.01);
  decal_stick_d.rotation.set(Math.PI / 2, Math.PI, 0);
  stickPivot.add(decal_stick_i, decal_stick_d);

  // Bloque gris oscuro en la cara superior del stick (Foto 2 y 3)
  const clamp_stick = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.24, 0.12, 0.14)), mat_gris_oscuro);
  clamp_stick.position.set(0, -0.50, 0.12);
  stickPivot.add(clamp_stick);

  const pin_stick = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12)), mat_cromo);
  pin_stick.rotation.z = Math.PI / 2;
  stickPivot.add(pin_stick);

  // Cucharón / Pala metálica con eslabón H gris oscuro y 5 dientes
  const bucketPivot = new THREE.Group();
  bucketPivot.name = "bucket_pivot";
  bucketPivot.position.set(0, -1.16, 0);
  stickPivot.add(bucketPivot);

  const h_link_a = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.22, 0.24, 0.08)), mat_gris_oscuro);
  h_link_a.position.set(0, 0.14, 0.16);
  h_link_a.rotation.x = -0.35;
  bucketPivot.add(h_link_a);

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
    reg_geom(crear_geometria_extruida(THREE, bucket_perfil, 0.36, 0.012)),
    mat_acero
  );
  mesh_bucket.rotation.y = -Math.PI / 2;
  mesh_bucket.castShadow = true;
  mesh_bucket.receiveShadow = true;
  bucketPivot.add(mesh_bucket);

  const labio = new THREE.Mesh(reg_geom(new THREE.BoxGeometry(0.38, 0.045, 0.14)), mat_gris_oscuro);
  labio.position.set(0, -0.27, -0.32);
  labio.rotation.x = 0.25;
  bucketPivot.add(labio);

  const geom_diente = reg_geom(new THREE.ConeGeometry(0.028, 0.115, 6));
  for (let i = -2; i <= 2; i++) {
    const diente = new THREE.Mesh(geom_diente, mat_cromo);
    diente.position.set(i * 0.075, -0.29, -0.41);
    diente.rotation.x = -Math.PI / 2 + 0.18;
    diente.castShadow = true;
    bucketPivot.add(diente);
  }

  const pin_bucket = new THREE.Mesh(reg_geom(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 12)), mat_cromo);
  pin_bucket.rotation.z = Math.PI / 2;
  bucketPivot.add(pin_bucket);

  // =========================================================================
  // 4. 4 PISTONES HIDRÁULICOS ARTICULADOS EN TIEMPO REAL
  // =========================================================================
  const crear_par_piston = (largo_camisa, largo_vastago, radio = 0.040) => {
    const camisa_group = new THREE.Group();
    const m_camisa = new THREE.Mesh(
      reg_geom(new THREE.CylinderGeometry(radio, radio, largo_camisa, 12)),
      mat_gris_oscuro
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

  const crear_ancla = (parent, x, y, z) => {
    const obj = new THREE.Object3D();
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  };

  const pistones = [
    {
      a: crear_ancla(turretSpring, -0.09, 0.24, 0.72),
      b: crear_ancla(boomPivot, 0.13, 0.58, 0.90),
      visual: crear_par_piston(0.72, 0.76, 0.040)
    },
    {
      a: crear_ancla(turretSpring, -0.35, 0.24, 0.72),
      b: crear_ancla(boomPivot, -0.13, 0.58, 0.90),
      visual: crear_par_piston(0.72, 0.76, 0.040)
    },
    {
      a: crear_ancla(boomPivot, 0, 1.30, 0.88),
      b: crear_ancla(stickPivot, 0, 0.34, -0.14),
      visual: crear_par_piston(0.66, 0.70, 0.038)
    },
    {
      a: crear_ancla(stickPivot, 0, -0.18, 0.16),
      b: crear_ancla(bucketPivot, 0, 0.10, 0.24),
      visual: crear_par_piston(0.60, 0.64, 0.032)
    }
  ];

  // =========================================================================
  // 5. POLVO DIRECCIONAL EN ORUGAS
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
      if (dust_timer > 0.20) {
        dust_timer = 0;
        const p = dust_pool[dust_cursor];
        dust_cursor = (dust_cursor + 1) % dust_pool.length;
        const side = dust_cursor % 2 === 0 ? 0.75 : -0.75;
        const dir_sign = snapshot.linearVel < 0 ? 1 : -1;
        const local_x = side + (Math.random() - 0.5) * 0.18;
        const local_z = dir_sign * 0.92 + (Math.random() - 0.5) * 0.22;
        const sin_y = Math.sin(snapshot.yaw);
        const cos_y = Math.cos(snapshot.yaw);

        p.mesh.position.set(
          local_x * cos_y + local_z * sin_y,
          0.10,
          -local_x * sin_y + local_z * cos_y
        );
        // Deriva del polvo en sentido contrario al avance
        const drift = dir_sign * 0.85;
        p.vx = drift * sin_y + (Math.random() - 0.5) * 0.28;
        p.vy = 0.25 + Math.random() * 0.22;
        p.vz = drift * cos_y + (Math.random() - 0.5) * 0.28;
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
      const escala = 0.65 + (1 - alpha) * 1.45;
      p.mesh.scale.setScalar(escala);
      p.mesh.material.opacity = alpha * 0.42;
    }
  }

  function actualizar_indicadores_movimiento(snapshot, elapsed_s) {
    // Flechas direccionales en piso para Avanzar / Retroceder
    const dir_glow = Number(snapshot.directionGlow || 0);
    if (dir_glow !== 0) {
      const es_reversa = dir_glow < 0;
      flechas_piso.rotation.y = es_reversa ? Math.PI : 0;
      lista_flechas.forEach((f, idx) => {
        f.visible = true;
        const wave = 0.35 + 0.65 * Math.max(0, Math.sin(elapsed_s * 6.5 - idx * 1.2));
        f.material.color.setHex(es_reversa ? 0xff7b47 : 0xffc233);
        f.material.opacity = wave * 0.72;
      });
    } else {
      lista_flechas.forEach((f) => {
        f.visible = false;
      });
    }

    // Aro de giro del chasis (Izquierda / Derecha / 90° / 360°)
    const spin_glow = Number(snapshot.spinGlow || 0);
    mat_aro_giro.opacity = spin_glow !== 0 ? 0.35 + 0.25 * Math.sin(elapsed_s * 8) : 0;

    // Collar de giro de torreta (Cabina Izquierda / Derecha)
    const turret_glow = Number(snapshot.turretGlow || 0);
    mat_aro_torreta.opacity = turret_glow !== 0 ? 0.45 + 0.30 * Math.sin(elapsed_s * 8) : 0;
  }

  function update(snapshot, dt, elapsed_s) {
    // 1. Chasis centrado en (0, 0, 0) con rumbo yaw
    root.position.set(0, 0, 0);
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

    // 3. Torreta y micro-suspensión + vibración motor
    turretPivot.rotation.y = snapshot.turretYaw;
    const vib = snapshot.en_movimiento ? Math.sin(elapsed_s * 34) * 0.004 : Math.sin(elapsed_s * 12) * 0.0012;
    turretSpring.rotation.x = snapshot.pitchSpring + vib;
    turretSpring.rotation.z = snapshot.rollSpring;

    // 4. Brazo articulado
    boomPivot.rotation.x = snapshot.boomAngle;
    stickPivot.rotation.x = snapshot.stickAngle;
    bucketPivot.rotation.x = snapshot.bucketAngle;

    // 5. Foco LED superior de la cabina y luces traseras
    const led_on = Boolean(snapshot.ledOn);
    spot_led.visible = led_on;
    haz_luz.visible = led_on;
    led_halo.visible = led_on;
    mat_foco_led.emissiveIntensity = led_on ? 3.2 : 0.05;
    mat_foco_led.color.setHex(led_on ? 0xfff8dc : 0x555860);

    const reversa = snapshot.linearVel < -0.1;
    mat_luz_trasera.emissiveIntensity = reversa ? 2.6 : (led_on ? 0.85 : 0.15);

    // 6. Ondas visuales de bocina/sonido
    if (snapshot.hornPulse > 0) {
      ondas_sonido.forEach((onda, idx) => {
        const fase = (1 - snapshot.hornPulse + idx * 0.32) % 1;
        onda.visible = true;
        const s = 1 + fase * 5.8;
        onda.scale.set(s, s, 1);
        onda.material.opacity = Math.max(0, (1 - fase) * 0.82 * snapshot.hornPulse);
      });
    } else {
      ondas_sonido.forEach((onda) => {
        onda.visible = false;
      });
    }

    // 7. Pistones hidráulicos, polvo e indicadores en piso
    root.updateMatrixWorld(true);
    actualizar_pistones();
    actualizar_polvo(snapshot, dt);
    actualizar_indicadores_movimiento(snapshot, elapsed_s);
  }

  function dispose() {
    geometrias_dispose.forEach((g) => g.dispose());
    materiales_dispose.forEach((m) => m.dispose());
    texturas_dispose.forEach((t) => t.dispose());
  }

  root.updateMatrixWorld(true);
  actualizar_pistones();

  return {
    root,
    dustGroup: dust_group,
    update,
    dispose
  };
}

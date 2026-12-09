/**
 * Pruebas unitarias de normalización de eventos multi-módulo y cinemática 3D.
 * Ejecutar con: node excavadora-3d/tests/kinematics.test.js
 */
import assert from "node:assert/strict";
import { normalizar_evento_ws, clasificar_origen, normalizar_comando_directo } from "../js/command-normalizer.js";
import { ExcavatorKinematics } from "../js/excavator-kinematics.js";

let aprobadas = 0;
function test(nombre, fn) {
  try {
    fn();
    aprobadas += 1;
    console.log(`PASS: ${nombre}`);
  } catch (err) {
    console.error(`FAIL: ${nombre} -> ${err.message}`);
    process.exitCode = 1;
  }
}

function avanzar_tiempo(kin, segundos, paso = 0.02) {
  let t = 0;
  while (t < segundos) {
    const dt = Math.min(paso, segundos - t);
    kin.step(dt);
    t += dt;
  }
}

test("1. Clasificación de origen para Control, Voz IA, Sensores, Gestos y Demos", () => {
  assert.equal(clasificar_origen("WEB-CONTROL").etiqueta, "Control");
  assert.equal(clasificar_origen("WEB-VOZ-IA-5.3").etiqueta, "Voz IA");
  assert.equal(clasificar_origen("WEB-SENSORES-5.2").etiqueta, "Sensores");
  assert.equal(clasificar_origen("WEB-CV-GESTOS-5.1").etiqueta, "Gestos");
  assert.equal(clasificar_origen("Demo: Excavación", "demo_movimiento").etiqueta, "Demo");
});

test("2. AVANZAR (1) y RETROCEDER (2) mantienen la excavadora centrada, giran orugas y mueven banda", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 1, origen: "WEB-CONTROL" }));
  avanzar_tiempo(kin, 1.0);
  const s1 = kin.obtener_snapshot();
  assert.equal(s1.x, 0);
  assert.equal(s1.z, 0);
  assert.ok(s1.groundScroll > 1.5, `Se esperaba groundScroll > 1.5, obtenido ${s1.groundScroll}`);
  assert.equal(s1.directionGlow, 1);
  assert.ok(s1.trackSpeedL > 0 && s1.trackSpeedR > 0);

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 2, origen: "WEB-VOZ-IA-5.3" }));
  avanzar_tiempo(kin, 1.0);
  const s2 = kin.obtener_snapshot();
  assert.equal(s2.x, 0);
  assert.equal(s2.z, 0);
  assert.ok(s2.groundScroll < s1.groundScroll - 1.5);
  assert.equal(s2.directionGlow, -1);
  assert.ok(s2.trackSpeedL < 0 && s2.trackSpeedR < 0);
});

test("3. GIRAR_IZQUIERDA (8) y GIRAR_DERECHA (7) rotan chasis en su lugar en sentido opuesto", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 8, origen: "WEB-SENSORES-5.2" }));
  avanzar_tiempo(kin, 0.8);
  const s_izq = kin.obtener_snapshot();
  assert.ok(s_izq.yaw > 0.8);
  assert.equal(s_izq.spinGlow, 1);
  assert.ok(s_izq.trackSpeedL < 0 && s_izq.trackSpeedR > 0);

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 7, origen: "WEB-CV-GESTOS-5.1" }));
  avanzar_tiempo(kin, 1.6);
  const s_der = kin.obtener_snapshot();
  assert.ok(s_der.yaw < -0.5);
  assert.equal(s_der.spinGlow, -1);
  assert.ok(s_der.trackSpeedL > 0 && s_der.trackSpeedR < 0);
});

test("4. Palanca izquierda (3) y derecha (4) giran torreta sin mover el chasis", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 3, origen: "WEB-VOZ-IA-5.3" }));
  avanzar_tiempo(kin, 0.8);
  let s = kin.obtener_snapshot();
  assert.ok(s.turretYaw > 0.9);
  assert.equal(s.turretGlow, 1);
  assert.equal(s.x, 0);
  assert.equal(s.z, 0);
  assert.equal(s.yaw, 0);

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 4, origen: "WEB-VOZ-IA-5.3" }));
  avanzar_tiempo(kin, 1.6);
  s = kin.obtener_snapshot();
  assert.ok(s.turretYaw < -0.7);
});

test("5. Subir (6) y bajar (5) brazo respetan límites físicos [0, 1] y altura positiva", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 6, origen: "WEB-CONTROL" }));
  avanzar_tiempo(kin, 2.0);
  let s = kin.obtener_snapshot();
  assert.equal(s.armProgress, 1);

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 5, origen: "WEB-CONTROL" }));
  avanzar_tiempo(kin, 3.0);
  s = kin.obtener_snapshot();
  assert.equal(s.armProgress, 0);
  assert.ok(s.boomAngle > 0 && s.stickAngle < 0);
});

test("6. Giros discretos 90° izq (13), 90° der (14) y 360° (15) completan ángulo y se detienen", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 13, origen: "WEB-VOZ-IA-5.3" }));
  avanzar_tiempo(kin, 1.4);
  let s = kin.obtener_snapshot();
  assert.ok(Math.abs(s.yaw - Math.PI / 2) < 1e-4);
  assert.equal(s.modo_activo, "DETENIDO");

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 14, origen: "WEB-CONTROL" }));
  avanzar_tiempo(kin, 1.4);
  s = kin.obtener_snapshot();
  assert.ok(Math.abs(s.yaw) < 1e-4);
  assert.equal(s.modo_activo, "DETENIDO");

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 15, origen: "WEB-CONTROL" }));
  avanzar_tiempo(kin, 3.3);
  s = kin.obtener_snapshot();
  assert.ok(Math.abs(s.yaw - Math.PI * 2) < 1e-4);
  assert.equal(s.modo_activo, "DETENIDO");
});

test("7. LED (11) y SONIDO (10) alternan auxiliares y detienen el movimiento previo", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 1, origen: "WEB-CONTROL" }));
  avanzar_tiempo(kin, 0.3);
  assert.equal(kin.obtener_snapshot().modo_activo, "AVANZAR");

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 11, origen: "WEB-VOZ-IA-5.3" }));
  let s = kin.obtener_snapshot();
  assert.equal(s.ledOn, false);
  assert.equal(s.modo_activo, "DETENIDO");
  assert.equal(s.linearVel, 0);
  assert.equal(s.trackSpeedL, 0);
  assert.equal(s.trackSpeedR, 0);

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 7, origen: "WEB-CONTROL" }));
  const res_sonido = kin.aplicar_comando(normalizar_comando_directo({ codigo: 10, origen: "WEB-CONTROL" }));
  s = kin.obtener_snapshot();
  assert.equal(res_sonido.disparar_bocina, false); // inició en true y alternó a false
  assert.equal(s.soundOn, false);
  assert.equal(s.hornPulse, 1);
  assert.equal(s.modo_activo, "DETENIDO");
  assert.equal(s.angularVel, 0);
});

test("8. DETENER (9) cancela demo local, giro discreto o movimiento continuo", () => {
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(normalizar_comando_directo({ codigo: 12, origen: "LOCAL-3D" }));
  avanzar_tiempo(kin, 0.5);
  assert.equal(kin.obtener_snapshot().modo_activo, "AVANZAR");

  kin.aplicar_comando(normalizar_comando_directo({ codigo: 9, origen: "WEB-SENSORES-5.2" }));
  const s = kin.obtener_snapshot();
  assert.equal(s.modo_activo, "DETENIDO");
  assert.equal(s.linearVel, 0);
  assert.equal(s.angularVel, 0);
  assert.equal(s.turretVel, 0);
  assert.equal(s.armVel, 0);
});

test("9. Eventos WSS reales (movimiento_individual, demo_movimiento, demo_fin, estado_inicial) se normalizan bien", () => {
  const mov = normalizar_evento_ws({
    evento: "movimiento_individual",
    id_vehiculo: 1,
    timestamp: "2026-12-05T07:00:00Z",
    datos: {
      id_historial: 501,
      codigo: 6,
      comando: "SUBIR_BRAZO",
      origen: "WEB-VOZ-IA-5.3"
    }
  });
  assert.equal(mov.codigo, 6);
  assert.equal(mov.fuente.etiqueta, "Voz IA");
  assert.equal(mov.es_estado_inicial, false);

  const demo = normalizar_evento_ws({
    evento: "demo_movimiento",
    id_vehiculo: 1,
    datos: { codigo: 3, comando: "GIRAR_PALANCA_IZQUIERDA", nombre_demo: "Rutina 1", paso_actual: 2, total_pasos: 4 }
  });
  assert.equal(demo.codigo, 3);
  assert.equal(demo.fuente.etiqueta, "Demo");
  assert.equal(demo.es_demo_paso, true);

  const fin = normalizar_evento_ws({ evento: "demo_fin", id_vehiculo: 1 });
  assert.equal(fin.codigo, 9);
  assert.equal(fin.es_fin_demo, true);

  const ini = normalizar_evento_ws({
    evento: "estado_inicial",
    id_vehiculo: 1,
    estado: { codigo: 1, comando: "AVANZAR", origen: "Amazon RDS" }
  });
  assert.equal(ini.es_estado_inicial, true);

  // Estado inicial no debe arrancar orugas autónomamente
  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(ini);
  avanzar_tiempo(kin, 0.5);
  assert.equal(kin.obtener_snapshot().modo_activo, "DETENIDO");
  assert.equal(kin.obtener_snapshot().z, 0);
});

test("10. Eventos malformados y comandos desconocidos se rechazan de forma segura", () => {
  assert.equal(normalizar_evento_ws(null), null);
  assert.equal(normalizar_evento_ws({}), null);
  assert.equal(normalizar_evento_ws({ evento: "desconocido" }), null);
  assert.equal(normalizar_comando_directo({ codigo: null, comando: "vuela al espacio" }), null);

  const kin = new ExcavatorKinematics();
  kin.aplicar_comando(null);
  assert.equal(kin.obtener_snapshot().modo_activo, "DETENIDO");
});

console.log(`\nResumen: ${aprobadas}/10 pruebas aprobadas.`);

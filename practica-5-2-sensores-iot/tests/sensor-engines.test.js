import assert from "node:assert/strict";
import { config } from "../js/config.js";
import {
  diferencia_angular_circular,
  normalizar_orientacion_pantalla,
  capturar_calibracion_neutral,
  recalibrar_rumbo_alpha,
  evaluar_orientacion
} from "../js/orientation-engine.js";
import {
  calcular_vector_arriba_dispositivo,
  proyectar_aceleracion_vertical_mundo,
  evaluar_sacudida
} from "../js/shake-engine.js";
import { CommandController, ESTADOS_CONTROL } from "../js/command-controller.js";
import { SensorManager } from "../js/sensor-manager.js";

async function runTest(nombre, fn) {
  try {
    const detalle = await fn();
    console.log(`[PASS] ${nombre}${detalle ? ` (${detalle})` : ""}`);
    return true;
  } catch (err) {
    console.error(`[FAIL] ${nombre}: ${err.message}`);
    process.exitCode = 1;
    return false;
  }
}

let aprobadas = 0;
let total = 0;
const tests_pendientes = [];
const test = (nombre, fn) => {
  total += 1;
  tests_pendientes.push({ nombre, fn });
};

const cal_estandar = capturar_calibracion_neutral({ alpha: 10, beta: 35, gamma: 0, screen_angle: 0, timestamp_ms: 1000 });
const ori_cfg = { ...config.orientacion, filtro_ema_alpha: 1 };

test("1. Postura neutral dentro de zona muerta -> NEUTRAL (DETENER cód 9)", () => {
  const res = evaluar_orientacion({ alpha: 18, beta: 40, gamma: -6, screen_angle: 0, timestamp_ms: 1100 }, cal_estandar, ori_cfg, null, 1100);
  assert.equal(res.simbolo, "NEUTRAL");
  assert.equal(res.codigo, 9);
  assert.equal(res.es_neutral, true);
  return `delta_beta=${res.metricas.delta_beta}°, delta_gamma=${res.metricas.delta_gamma}°`;
});

test("2. Cruce circular 359°/0° de Alpha (cabina izquierda/derecha sin saltos)", () => {
  const d1 = diferencia_angular_circular(5, 350); // +15°
  const d2 = diferencia_angular_circular(350, 5); // -15°
  assert.equal(d1, 15);
  assert.equal(d2, -15);

  const cal_350 = capturar_calibracion_neutral({ alpha: 350, beta: 30, gamma: 0, screen_angle: 0, timestamp_ms: 100 });
  const r_izq = evaluar_orientacion({ alpha: 16, beta: 30, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_350, ori_cfg, null, 200);
  const r_der = evaluar_orientacion({ alpha: 320, beta: 30, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_350, ori_cfg, null, 200);
  assert.equal(r_izq.simbolo, "ROTAR_CABINA_IZQ");
  assert.equal(r_izq.codigo, 3);
  assert.equal(r_der.simbolo, "ROTAR_CABINA_DER");
  assert.equal(r_der.codigo, 4);
  return `350->16=+26° (${r_izq.codigo}), 350->320=-30° (${r_der.codigo})`;
});

test("3. Inclinaciones de orugas (Beta adelante/atrás, Gamma izq/der)", () => {
  const r_av = evaluar_orientacion({ alpha: 10, beta: 14, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  const r_ret = evaluar_orientacion({ alpha: 10, beta: 58, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  const r_izq = evaluar_orientacion({ alpha: 10, beta: 35, gamma: -22, screen_angle: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  const r_der = evaluar_orientacion({ alpha: 10, beta: 35, gamma: 22, screen_angle: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  assert.equal(r_av.codigo, 1);
  assert.equal(r_ret.codigo, 2);
  assert.equal(r_izq.codigo, 8);
  assert.equal(r_der.codigo, 7);
  return `Av=${r_av.codigo}, Ret=${r_ret.codigo}, Izq=${r_izq.codigo}, Der=${r_der.codigo}`;
});

test("4. Histéresis y filtro pasa-bajas EMA atenúan ruido en banda límite", () => {
  // Muestra en banda intermedia (delta_beta = -14°, entre zm=10 y act=16)
  const sin_previo = evaluar_orientacion({ alpha: 10, beta: 21, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  assert.equal(sin_previo.simbolo, "TRANSICION");

  // Con gesto previo activo e histéresis de 3° (libera bajo 13°), -14° se mantiene activo
  const con_previo = evaluar_orientacion(
    { alpha: 10, beta: 21, gamma: 0, screen_angle: 0, timestamp_ms: 220 },
    cal_estandar,
    ori_cfg,
    { simbolo_activo: "INCLINAR_ADELANTE", filtrado: { delta_alpha: 0, delta_beta: -14, delta_gamma: 0 } },
    220
  );
  assert.equal(con_previo.simbolo, "INCLINAR_ADELANTE");

  // Filtro EMA suaviza pico aislado de ruido
  const r_ruido = evaluar_orientacion(
    { alpha: 10, beta: 10, gamma: 0, screen_angle: 0, timestamp_ms: 240 },
    cal_estandar,
    { ...config.orientacion, filtro_ema_alpha: 0.25 },
    { simbolo_activo: null, filtrado: { delta_alpha: 0, delta_beta: 0, delta_gamma: 0 } },
    240
  );
  assert.ok(Math.abs(r_ruido.metricas.delta_beta) < 8, "EMA debe amortiguar pico súbito");
  return `SinPrev=${sin_previo.simbolo}, Histeresis=${con_previo.simbolo}, EMA_delta=${r_ruido.metricas.delta_beta}°`;
});

test("5. Transformación por rotación de pantalla (90° y 270°) y conflicto entre ejes", () => {
  const rot90 = normalizar_orientacion_pantalla(0, -25, 90);
  assert.equal(rot90.beta, 25);
  const rot270 = normalizar_orientacion_pantalla(0, 25, 270);
  assert.equal(rot270.beta, 25);

  const conf = evaluar_orientacion({ alpha: 45, beta: 12, gamma: 26, screen_angle: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  assert.equal(conf.conflicto, true);
  assert.equal(conf.codigo, 9);
  return `Rot90_beta=${rot90.beta}, Conflicto=${conf.simbolo}`;
});

test("6. Rechazo de valores null y muestras atrasadas (> 800 ms)", () => {
  const nulo = evaluar_orientacion({ alpha: null, beta: 35, gamma: 0, timestamp_ms: 200 }, cal_estandar, ori_cfg, null, 200);
  const atrasada = evaluar_orientacion({ alpha: 10, beta: 10, gamma: 0, timestamp_ms: 100 }, cal_estandar, ori_cfg, null, 1500);
  assert.equal(nulo.es_invalido, true);
  assert.equal(nulo.codigo, 9);
  assert.equal(atrasada.simbolo, "DATOS_ATRASADOS");
  assert.equal(atrasada.codigo, 9);
  return `Nulo=${nulo.simbolo}, Atrasada=${atrasada.simbolo}`;
});

test("7. Proyección al eje vertical del mundo con teléfono horizontal (0°) e inclinado (45°/90°)", () => {
  const u0 = calcular_vector_arriba_dispositivo(0, 0);
  assert.ok(Math.abs(u0.z - 1) < 0.01);
  const a45 = proyectar_aceleracion_vertical_mundo({ x: 0, y: 5, z: 5 }, { beta: 45, gamma: 0 });
  assert.ok(a45 > 7.0 && a45 < 7.2);
  const a90 = proyectar_aceleracion_vertical_mundo({ x: 0, y: 8, z: 0 }, { beta: 90, gamma: 0 });
  assert.equal(a90, 8);
  return `a_vert_45=${a45} m/s², a_vert_90=${a90} m/s²`;
});

test("8. Sacudida vertical arriba (cód 6) con frenado contrario y bloqueo 800 ms anti-doble-disparo", () => {
  const ori = { beta: 0, gamma: 0 };
  const s1 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: 8.2 }, timestamp_ms: 1000 }, ori, config.sacudida, null, 1000);
  assert.equal(s1.en_reconocimiento, true);
  assert.equal(s1.detectado, false);

  // Frenado contrario a los 160 ms confirma SACUDIDA_ARRIBA (cód 6)
  const s2 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: -6.0 }, timestamp_ms: 1160 }, ori, config.sacudida, s1.siguiente_estado, 1160);
  assert.equal(s2.detectado, true);
  assert.equal(s2.simbolo, "SACUDIDA_ARRIBA");
  assert.equal(s2.codigo, 6);

  // Rebote fuerte 150 ms después sigue bloqueado (no dispara SACUDIDA_ABAJO)
  const s3 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: 7.5 }, timestamp_ms: 1310 }, ori, config.sacudida, s2.siguiente_estado, 1310);
  assert.equal(s3.bloqueado, true);
  assert.equal(s3.detectado, false);
  return `Confirmado=${s2.simbolo}(${s2.codigo}), BloqueoPosterior=${s3.bloqueado}`;
});

test("9. Sacudida vertical abajo (cód 5) y expiración de impulso sin frenado", () => {
  const ori = { beta: 0, gamma: 0 };
  const b1 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: -7.5 }, timestamp_ms: 3000 }, ori, config.sacudida, null, 3000);
  const b2 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: 4.0 }, timestamp_ms: 3180 }, ori, config.sacudida, b1.siguiente_estado, 3180);
  assert.equal(b2.detectado, true);
  assert.equal(b2.simbolo, "SACUDIDA_ABAJO");
  assert.equal(b2.codigo, 5);

  const exp1 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: 6.5 }, timestamp_ms: 5000 }, ori, config.sacudida, null, 5000);
  const exp2 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: -4.0 }, timestamp_ms: 5450 }, ori, config.sacudida, exp1.siguiente_estado, 5450);
  assert.equal(exp2.detectado, false);
  return `Abajo=${b2.simbolo}(${b2.codigo}), Expirada=${exp2.detectado}`;
});

test("10. Estimación de gravedad cuando acceleration es null + rechazo si no es fiable", () => {
  const ori = { beta: 0, gamma: 0 };
  let st = null;
  for (let i = 0; i < 6; i++) {
    const r = evaluar_sacudida(
      { acceleration: { x: null, y: null, z: null }, accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, timestamp_ms: 100 + i * 20 },
      ori,
      config.sacudida,
      st,
      100 + i * 20
    );
    st = r.siguiente_estado;
  }
  const ok_est = evaluar_sacudida(
    { acceleration: null, accelerationIncludingGravity: { x: 0, y: 0, z: 17.5 }, timestamp_ms: 300 },
    ori,
    config.sacudida,
    st,
    300
  );
  assert.equal(ok_est.fuente, "gravedad_estimada");
  assert.equal(ok_est.fiable, true);
  assert.ok(ok_est.a_vertical_mundo > 6.5);

  const no_fiable = evaluar_sacudida({ acceleration: null, accelerationIncludingGravity: null, timestamp_ms: 400 }, ori, config.sacudida, null, 400);
  assert.equal(no_fiable.fiable, false);
  return `Fuente=${ok_est.fuente} (${ok_est.a_vertical_mundo} m/s²), NulaFiable=${no_fiable.fiable}`;
});

test("11. CommandController: habilitación mantenida, requisito neutral, 250 ms y desarme sin reenvío", async () => {
  const enviados = [];
  const adaptador_mock = {
    async enviar_comando(id_comando) {
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: 99 };
    }
  };
  const ctrl = new CommandController(adaptador_mock);
  ctrl.iniciar();
  assert.equal(ctrl.estado_actual, ESTADOS_CONTROL.LOCAL);
  assert.equal(ctrl.armado, false);

  ctrl.establecer_habilitacion_mantenida(true);
  // Sin pasar por neutral no debe mover
  ctrl.actualizar({ orientacion_eval: { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_ADELANTE", codigo: 1 } }, 1000);
  ctrl.actualizar({ orientacion_eval: { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_ADELANTE", codigo: 1 } }, 1400);
  assert.equal(ctrl.ultimo_codigo_activo, 9);

  // Pasa por neutral y luego sostiene 300 ms -> activa código 1
  ctrl.actualizar({ orientacion_eval: { valido: true, es_invalido: false, es_neutral: true, es_ambiguo: false, conflicto: false, simbolo: "NEUTRAL", codigo: 9 } }, 1500);
  ctrl.actualizar({ orientacion_eval: { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_ADELANTE", codigo: 1 } }, 1600);
  ctrl.actualizar({ orientacion_eval: { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_ADELANTE", codigo: 1 } }, 1900);
  assert.equal(ctrl.ultimo_codigo_activo, 1);

  // Soltar habilitación mantenida detiene (9) y bloquea
  ctrl.establecer_habilitacion_mantenida(false);
  assert.equal(ctrl.ultimo_codigo_activo, 9);
  assert.equal(enviados.length, 0, "En modo LOCAL no debe enviar HTTP a AWS");

  // Modo remoto armado y fallo de red -> desarma y no reproduce
  ctrl.establecer_disponibilidad_red({ api: true, ws: true });
  ctrl.establecer_sensores_activos(true);
  ctrl.establecer_modo_local(false);
  assert.equal(ctrl.establecer_armado(true), true);
  await ctrl.desarmar_por_fallo("Caída WSS simulada", false);
  assert.equal(ctrl.armado, false);
  assert.equal(ctrl.estado_actual, ESTADOS_CONTROL.DESARMADO);
  return `Estado=${ctrl.estado_actual}, LocalNoHTTP=true, NeutralRequerido=OK`;
});

test("12. Margen anti-rebote (cooldown 450 ms, anti-parpadeo neutral 160 ms) y auto-cambio a AWS al armar", async () => {
  const enviados = [];
  const adaptador_mock = {
    async enviar_comando(id_comando) {
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: enviados.length };
    }
  };
  const ctrl = new CommandController(adaptador_mock);
  ctrl.iniciar();
  ctrl.establecer_disponibilidad_red({ api: true, ws: true });
  ctrl.establecer_sensores_activos(true);

  // Al armar estando en modo local, cambia automáticamente a modo remoto ARMADO
  assert.equal(ctrl.establecer_armado(true), true);
  assert.equal(ctrl.modo_local, false);
  assert.equal(ctrl.estado_actual, ESTADOS_CONTROL.ARMADO);

  ctrl.establecer_habilitacion_mantenida(true);
  const neutral = { valido: true, es_invalido: false, es_neutral: true, es_ambiguo: false, conflicto: false, simbolo: "NEUTRAL", codigo: 9 };
  const adelante = { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_ADELANTE", codigo: 1 };
  const giro_izq = { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_IZQUIERDA", codigo: 8 };

  // Pasa por neutral y confirma AVANZAR en t=1300
  ctrl.actualizar({ orientacion_eval: neutral }, 1000);
  ctrl.actualizar({ orientacion_eval: adelante }, 1050);
  ctrl.actualizar({ orientacion_eval: adelante }, 1300);
  assert.equal(ctrl.ultimo_codigo_activo, 1);
  assert.deepEqual(enviados, [1]);

  // Cambio rápido a GIRO_IZQ antes de cumplir cooldown de 450 ms (1300 -> 1650 = 350 ms) NO despacha aún
  ctrl.actualizar({ orientacion_eval: giro_izq }, 1350);
  ctrl.actualizar({ orientacion_eval: giro_izq }, 1650);
  assert.deepEqual(enviados, [1]);

  // Una vez superado el cooldown de 450 ms (t=1760 >= 1750), sí despacha cód 8
  ctrl.actualizar({ orientacion_eval: giro_izq }, 1760);
  assert.equal(ctrl.ultimo_codigo_activo, 8);
  assert.deepEqual(enviados, [1, 8]);

  // Parpadeo breve por neutral (< 160 ms) no envía DETENER espurio; neutral sostenido >= 160 ms sí detiene
  ctrl.actualizar({ orientacion_eval: neutral }, 2000);
  ctrl.actualizar({ orientacion_eval: neutral }, 2100);
  assert.deepEqual(enviados, [1, 8]);
  ctrl.actualizar({ orientacion_eval: neutral }, 2170);
  assert.equal(ctrl.ultimo_codigo_activo, 9);
  assert.deepEqual(enviados, [1, 8, 9]);

  // Soltar habilitación mantenida con movimiento activo detiene de inmediato (0 ms)
  ctrl.actualizar({ orientacion_eval: adelante }, 2400);
  ctrl.actualizar({ orientacion_eval: adelante }, 2700);
  assert.deepEqual(enviados, [1, 8, 9, 1]);
  ctrl.establecer_habilitacion_mantenida(false);
  assert.equal(ctrl.ultimo_codigo_activo, 9);
  assert.deepEqual(enviados, [1, 8, 9, 1, 9]);

  return `Enviados=[${enviados.join(",")}]`;
});

test("13. Postura vertical (iPhone ~86°) sin bloqueo gimbal ni deriva lateral en giro o inclinación", () => {
  const cal_vert = capturar_calibracion_neutral({
    alpha: 120,
    beta: 86,
    gamma: 0,
    screen_angle: 0,
    timestamp_ms: 1000
  });

  // Ruido gimbal de Euler estando vertical (alpha y gamma oscilan +-25° en sentidos opuestos) -> debe permanecer NEUTRAL
  const ruido_gamma = evaluar_orientacion(
    { alpha: 95, beta: 86, gamma: 25, screen_angle: 0, timestamp_ms: 1100 },
    cal_vert,
    ori_cfg,
    null,
    1100
  );
  assert.equal(ruido_gamma.simbolo, "NEUTRAL");
  assert.equal(ruido_gamma.codigo, 9);
  assert.ok(Math.abs(ruido_gamma.metricas.delta_gamma) < 4);

  // Inclinación hacia atrás cruzando los 90° (salto gimbal real de iOS/Android: alpha+180, gamma=180)
  const atras_gimbal = evaluar_orientacion(
    { alpha: 300, beta: 74, gamma: 180, screen_angle: 0, timestamp_ms: 1200 },
    cal_vert,
    ori_cfg,
    null,
    1200
  );
  assert.equal(atras_gimbal.simbolo, "INCLINAR_ATRAS");
  assert.equal(atras_gimbal.codigo, 2);
  assert.ok(Math.abs(atras_gimbal.metricas.delta_gamma) < 2);
  assert.ok(Math.abs(atras_gimbal.metricas.delta_alpha) < 2);

  // Inclinación hacia delante desde postura vertical
  const adelante_vert = evaluar_orientacion(
    { alpha: 120, beta: 64, gamma: 0, screen_angle: 0, timestamp_ms: 1300 },
    cal_vert,
    ori_cfg,
    null,
    1300
  );
  assert.equal(adelante_vert.simbolo, "INCLINAR_ADELANTE");
  assert.equal(adelante_vert.codigo, 1);

  // Giro lateral tipo volante 25° a la derecha estando vertical (euler acoplado en iOS)
  const der_vert = evaluar_orientacion(
    { alpha: 38.5, beta: 64.7, gamma: 80.6, screen_angle: 0, timestamp_ms: 1400 },
    cal_vert,
    ori_cfg,
    null,
    1400
  );
  assert.equal(der_vert.simbolo, "INCLINAR_DERECHA");
  assert.equal(der_vert.codigo, 7);
  assert.ok(Math.abs(der_vert.metricas.delta_beta) < 2);

  // Giro de cabina horizontal (+28°) estando vertical
  const cab_vert = evaluar_orientacion(
    { alpha: 148, beta: 86, gamma: 0, screen_angle: 0, timestamp_ms: 1500 },
    cal_vert,
    ori_cfg,
    null,
    1500
  );
  assert.equal(cab_vert.simbolo, "ROTAR_CABINA_IZQ");
  assert.equal(cab_vert.codigo, 3);
  assert.ok(Math.abs(cab_vert.metricas.delta_gamma) < 2);

  return `RuidoGamma=${ruido_gamma.metricas.delta_gamma}°, AtrasGimbal=${atras_gimbal.metricas.delta_beta}°, DerVert=${der_vert.metricas.delta_gamma}°`;
});

test("14. Arbitraje por eje dominante (retroceso con leve inclinación) y sacudida iOS Safari invertida", () => {
  // Retroceso claro (+30°) con leve ladeo (+17°) -> gana eje dominante Beta (RETROCEDER cód 2) sin falso conflicto
  const ret_con_ladeo = evaluar_orientacion(
    { alpha: 10, beta: 65, gamma: 19, screen_angle: 0, timestamp_ms: 1600 },
    cal_estandar,
    ori_cfg,
    null,
    1600
  );
  assert.equal(ret_con_ladeo.simbolo, "INCLINAR_ATRAS");
  assert.equal(ret_con_ladeo.codigo, 2);
  assert.equal(ret_con_ladeo.conflicto, false);

  // Sacudida hacia arriba en iPhone Safari (reposo con gravedad -9.81, luego impulso -7.5 y freno +3.5 a 80 ms)
  const ori = { beta: 0, gamma: 0 };
  const s0 = evaluar_sacudida(
    {
      acceleration: { x: 0, y: 0, z: 0 },
      accelerationIncludingGravity: { x: 0, y: 0, z: -9.81 },
      timestamp_ms: 1950
    },
    ori,
    config.sacudida,
    null,
    1950
  );
  const s1 = evaluar_sacudida(
    {
      acceleration: { x: 0, y: 0, z: -7.5 },
      accelerationIncludingGravity: { x: 0, y: 0, z: -17.31 },
      timestamp_ms: 2000
    },
    ori,
    config.sacudida,
    s0.siguiente_estado,
    2000
  );
  assert.equal(s1.en_reconocimiento, true);

  const s2 = evaluar_sacudida(
    {
      acceleration: { x: 0, y: 0, z: 3.5 },
      accelerationIncludingGravity: { x: 0, y: 0, z: -6.31 },
      timestamp_ms: 2080
    },
    ori,
    config.sacudida,
    s1.siguiente_estado,
    2080
  );
  assert.equal(s2.detectado, true);
  assert.equal(s2.simbolo, "SACUDIDA_ARRIBA");
  assert.equal(s2.codigo, 6);

  return `Dominante=${ret_con_ladeo.simbolo}(${ret_con_ladeo.codigo}), SacudidaIOS=${s2.simbolo}(${s2.codigo})`;
});

test("15. Re-cero de Alpha al pulsar, sacudida rápida (45 ms / 4.5 m/s²) y táctil Sonido/LED sin STOP espurio", async () => {
  // a) Re-cero Alpha mantiene beta calibrada pero centra nuevo rumbo (evita falsos conflictos de cabina)
  const cal_ini = capturar_calibracion_neutral({ alpha: 20, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 100 });
  const cal_recentrada = recalibrar_rumbo_alpha(cal_ini, { alpha: 110, beta: 80, gamma: 0, screen_angle: 0 });
  const centrado = evaluar_orientacion({ alpha: 110, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_recentrada, ori_cfg, null, 200);
  assert.equal(centrado.simbolo, "NEUTRAL");
  assert.equal(centrado.metricas.delta_alpha, 0);

  const cab_izq = evaluar_orientacion({ alpha: 136, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 250 }, cal_recentrada, ori_cfg, null, 250);
  const cab_der = evaluar_orientacion({ alpha: 84, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 300 }, cal_recentrada, ori_cfg, null, 300);
  assert.equal(cab_izq.codigo, 3);
  assert.equal(cab_der.codigo, 4);

  // b) Sacudida rápida (4.5 m/s², frenado a 45 ms) -> SUBIR_BRAZO (6)
  const f1 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: 4.5 }, timestamp_ms: 1000 }, { beta: 0, gamma: 0 }, config.sacudida, null, 1000);
  const f2 = evaluar_sacudida({ acceleration: { x: 0, y: 0, z: -2.5 }, timestamp_ms: 1045 }, { beta: 0, gamma: 0 }, config.sacudida, f1.siguiente_estado, 1045);
  assert.equal(f2.detectado, true);
  assert.equal(f2.codigo, 6);

  // c) Botones táctiles Sonido (10) y Luz LED (11) envían sin provocar DETENER al volver a neutral ni soltar
  const enviados = [];
  const ctrl = new CommandController({
    async enviar_comando(id_comando) {
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: enviados.length };
    }
  });
  ctrl.iniciar();
  ctrl.establecer_disponibilidad_red({ api: true, ws: true });
  ctrl.establecer_sensores_activos(true);
  assert.equal(ctrl.establecer_armado(true), true);

  await ctrl.ejecutar_comando_tactil(10, "Botón táctil (Sonido)");
  await ctrl.ejecutar_comando_tactil(11, "Botón táctil (Luz LED)");
  assert.equal(ctrl.movimiento_no_stop_activo, false);

  ctrl.establecer_habilitacion_mantenida(true);
  ctrl.actualizar({ orientacion_eval: { valido: true, es_invalido: false, es_neutral: true, es_ambiguo: false, conflicto: false, simbolo: "NEUTRAL", codigo: 9 } }, 1500);
  ctrl.establecer_habilitacion_mantenida(false);
  assert.deepEqual(enviados, [10, 11]);

  return `ReceroCab=[${cab_izq.codigo},${cab_der.codigo}], Shake45ms=${f2.codigo}, Tactil=[${enviados.join(",")}]`;
});

test("16. Recuperación SensorManager para armar AWS, prioridad sacudida sobre conflicto y cabina ±19°", async () => {
  const enviados = [];
  const eventos_estado = [];
  const ctrl = new CommandController({
    async enviar_comando(id_comando) {
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: enviados.length };
    }
  });
  ctrl.iniciar();
  ctrl.establecer_disponibilidad_red({ api: true, ws: true });

  // a) Recuperación de SensorManager tras pausa temporal -> sensores_listos vuelve a true y permite armar AWS
  const mgr = new SensorManager({
    on_estado_sensores: (estado) => {
      eventos_estado.push(estado);
      ctrl.establecer_sensores_activos(estado === "online");
    }
  });
  mgr.activos = true;
  mgr._procesar_device_orientation({ alpha: 10, beta: 80, gamma: 0 });
  assert.equal(mgr.estado_actual_sensores, "online");
  assert.equal(ctrl.sensores_listos, true);

  mgr.ultima_muestra_ori_ms = performance.now() - 3500;
  mgr._verificar_lecturas_vivas();
  assert.equal(mgr.estado_actual_sensores, "offline");
  assert.equal(ctrl.establecer_armado(true), false);
  assert.ok(ctrl.ultimo_error_armado.length > 0);

  mgr._procesar_device_orientation({ alpha: 10, beta: 80, gamma: 0 });
  assert.equal(mgr.estado_actual_sensores, "online");
  assert.equal(ctrl.sensores_listos, true);
  assert.equal(ctrl.establecer_armado(true), true);

  // b) Sacudida vertical tiene prioridad sobre conflicto de orientación (Punto 5.4)
  ctrl.establecer_habilitacion_mantenida(true);
  ctrl.actualizar(
    { orientacion_eval: { valido: true, es_invalido: false, es_neutral: true, es_ambiguo: false, conflicto: false, simbolo: "NEUTRAL", codigo: 9 } },
    2000
  );
  assert.equal(ctrl.requiere_neutral, false);

  const conflicto_ori = {
    valido: true,
    es_invalido: false,
    es_neutral: false,
    es_ambiguo: false,
    conflicto: true,
    simbolo: "CONFLICTO_EJES",
    codigo: 9,
    motivo: "Conflicto durante sacudida"
  };

  ctrl.actualizar(
    { orientacion_eval: conflicto_ori, sacudida_eval: { en_reconocimiento: true, detectado: false } },
    2020
  );
  assert.equal(ctrl.requiere_neutral, false, "Reconocimiento de sacudida debe suspender conflicto de orientación");

  ctrl.actualizar(
    {
      orientacion_eval: conflicto_ori,
      sacudida_eval: { en_reconocimiento: false, detectado: true, simbolo: "SACUDIDA_ARRIBA", codigo: 6, motivo: "Sacudida arriba" }
    },
    2070
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(enviados, [6]);
  assert.notEqual(ctrl.timer_pulso_sacudida, null);
  ctrl._limpiar_pulso_sacudida();

  // c) Cabina Alpha ±19° activa Palanca izquierda (3) y Palanca derecha (4)
  const cal_cab = capturar_calibracion_neutral({ alpha: 100, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 100 });
  const pal_izq = evaluar_orientacion({ alpha: 119, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 200 }, cal_cab, ori_cfg, null, 200);
  const pal_der = evaluar_orientacion({ alpha: 81, beta: 80, gamma: 0, screen_angle: 0, timestamp_ms: 250 }, cal_cab, ori_cfg, null, 250);
  assert.equal(pal_izq.codigo, 3);
  assert.equal(pal_der.codigo, 4);

  return `Estados=${eventos_estado.join("->")}, Shake=[${enviados.join(",")}], Cabina=[${pal_izq.codigo},${pal_der.codigo}]`;
});

test("17. Pulso de brazo 2000 ms protegido durante latencia HTTP y bloqueo de avance/retroceso al sacudir", async () => {
  assert.equal(config.sacudida.pulso_simulado_ms, 2000);
  const enviados = [];
  const ctrl = new CommandController({
    async enviar_comando(id_comando) {
      await new Promise((r) => setTimeout(r, 220));
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: enviados.length };
    }
  });
  ctrl.iniciar();
  assert.equal(ctrl.pulso_simulado_ms, 2000);
  ctrl.establecer_disponibilidad_red({ api: true, ws: true });
  ctrl.establecer_sensores_activos(true);
  assert.equal(ctrl.establecer_armado(true), true);

  ctrl.establecer_habilitacion_mantenida(true);
  const neutral = { valido: true, es_invalido: false, es_neutral: true, es_ambiguo: false, conflicto: false, simbolo: "NEUTRAL", codigo: 9 };
  const adelante = { valido: true, es_invalido: false, es_neutral: false, es_ambiguo: false, conflicto: false, simbolo: "INCLINAR_ADELANTE", codigo: 1 };

  ctrl.actualizar({ orientacion_eval: neutral }, 1000);
  assert.equal(ctrl.requiere_neutral, false);

  // Aceleración vertical suave (1.5 m/s²) bloquea Avanzar durante y hasta 450 ms después
  ctrl.actualizar(
    {
      orientacion_eval: adelante,
      sacudida_eval: { a_vertical_mundo: 1.5, bloqueado: false, en_reconocimiento: false, detectado: false }
    },
    1100
  );
  ctrl.actualizar(
    {
      orientacion_eval: adelante,
      sacudida_eval: { a_vertical_mundo: 0.2, bloqueado: false, en_reconocimiento: false, detectado: false }
    },
    1400
  );
  assert.deepEqual(enviados, []);

  // Regresión condición de carrera HTTP (>160 ms): pulso activo no se cancela por neutral mientras POST está en vuelo
  ctrl.actualizar(
    {
      orientacion_eval: neutral,
      sacudida_eval: { en_reconocimiento: false, detectado: true, simbolo: "SACUDIDA_ARRIBA", codigo: 6, motivo: "Sacudida arriba" }
    },
    2000
  );
  assert.equal(ctrl.pulso_sacudida_activo, true);
  assert.equal(ctrl.requiere_neutral, true);

  ctrl.actualizar({ orientacion_eval: neutral, sacudida_eval: { a_vertical_mundo: 0.1, bloqueado: false } }, 2020);
  ctrl.actualizar({ orientacion_eval: neutral, sacudida_eval: { a_vertical_mundo: 0.1, bloqueado: false } }, 2200);
  assert.equal(ctrl.requiere_neutral, true);
  assert.equal(ctrl.pulso_sacudida_activo, true);

  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(enviados, [6]);
  assert.notEqual(ctrl.timer_pulso_sacudida, null);
  ctrl._limpiar_pulso_sacudida();

  // Ventana post-sacudida (2000 + 2000 + 900 = 4900 ms): inclinación residual no dispara Avanzar
  ctrl.actualizar({ orientacion_eval: neutral, sacudida_eval: { a_vertical_mundo: 0.1, bloqueado: false } }, 4100);
  ctrl.actualizar({ orientacion_eval: adelante, sacudida_eval: { a_vertical_mundo: 0.1, bloqueado: false } }, 4200);
  ctrl.actualizar({ orientacion_eval: adelante, sacudida_eval: { a_vertical_mundo: 0.1, bloqueado: false } }, 4550);
  assert.deepEqual(enviados, [6]);

  return `Pulso=${ctrl.pulso_simulado_ms}ms, RaceHTTP_OK=[${enviados.join(",")}]`;
});

for (const t of tests_pendientes) {
  if (await runTest(t.nombre, t.fn)) aprobadas += 1;
}
console.log(`\nResultado final: ${aprobadas}/${total} pruebas aprobadas.`);

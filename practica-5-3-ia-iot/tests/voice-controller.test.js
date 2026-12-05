import assert from "node:assert/strict";
import { config } from "../frontend/js/config.js";
import {
  validar_propuesta_ia,
  interpretar_texto_local,
  resolver_codigo_catalogo,
  extraer_orden_wake_word
} from "../frontend/js/ai-client.js";
import { VoiceCommandController, ESTADOS_VOZ } from "../frontend/js/command-controller.js";

let aprobadas = 0;
let total = 0;
const pruebas = [];

function test(nombre, fn) {
  total += 1;
  pruebas.push({ nombre, fn });
}

test("1. Validación estricta acepta los 15 códigos del catálogo real y aliases canónicos", () => {
  for (const cmd of config.catalogo_respaldo) {
    const res = validar_propuesta_ia(
      { valido: true, transcripcion: `comando ${cmd.nombre}`, codigo: String(cmd.codigo), duracion_ms: 700 },
      config.catalogo_respaldo,
      config.control_seguro
    );
    assert.equal(res.valido, true);
    assert.equal(res.codigo, String(cmd.codigo));
    assert.equal(res.id_comando, cmd.id_comando);
  }
  assert.equal(resolver_codigo_catalogo("SUBIR_PALA", config.catalogo_respaldo), "6");
  assert.equal(resolver_codigo_catalogo("BAJAR_BRAZO", config.catalogo_respaldo), "5");
});

test("2. Rechaza negaciones, ambigüedad, multiorden, silencio, SQL y tipos erróneos", () => {
  const casos = [
    { valido: true, transcripcion: "no avances por favor", codigo: "1", duracion_ms: 600 },
    { valido: true, transcripcion: "avanza y luego sube el brazo", codigo: "1", duracion_ms: 600 },
    { valido: true, transcripcion: "   ", codigo: "1", duracion_ms: 600 },
    { valido: true, transcripcion: "SELECT * FROM movimientos", codigo: "1", duracion_ms: 600 },
    { valido: true, transcripcion: "avanza", codigo: "99", duracion_ms: 600 },
    { valido: true, transcripcion: "sube el brazo", codigo: "6", duracion_ms: -200 },
    { valido: true, transcripcion: "sube el brazo", codigo: "6", duracion_ms: 9500 },
    { valido: "si", transcripcion: "avanza", codigo: "1", duracion_ms: 500 },
    { valido: false, transcripcion: "mmm no se", codigo: null, duracion_ms: 0 }
  ];
  for (const c of casos) {
    const res = validar_propuesta_ia(c, config.catalogo_respaldo, config.control_seguro);
    assert.equal(res.valido, false, `Debió rechazar: ${JSON.stringify(c)}`);
    assert.equal(res.codigo, null);
  }
});

test("3. Acota duración de pulso entre 500 y 1000 ms y fija 0 ms para DETENER", () => {
  const r_brazo = validar_propuesta_ia(
    { valido: true, transcripcion: "sube el brazo", codigo: "6", duracion_ms: 150 },
    config.catalogo_respaldo,
    config.control_seguro
  );
  assert.equal(r_brazo.valido, true);
  assert.equal(r_brazo.duracion_ms, 500);

  const r_brazo_max = validar_propuesta_ia(
    { valido: true, transcripcion: "baja el brazo", codigo: "5", duracion_ms: 2500 },
    config.catalogo_respaldo,
    config.control_seguro
  );
  assert.equal(r_brazo_max.valido, true);
  assert.equal(r_brazo_max.duracion_ms, 1000);

  const r_stop = validar_propuesta_ia(
    { valido: true, transcripcion: "detente", codigo: "9", duracion_ms: 800 },
    config.catalogo_respaldo,
    config.control_seguro
  );
  assert.equal(r_stop.valido, true);
  assert.equal(r_stop.duracion_ms, 0);
});

test("4. Intérprete local de prueba reconoce frases en español y rechaza multiórdenes", () => {
  assert.equal(interpretar_texto_local("avanza", config.catalogo_respaldo).codigo, "1");
  assert.equal(interpretar_texto_local("sube la pala", config.catalogo_respaldo).codigo, "6");
  assert.equal(interpretar_texto_local("palanca a la izquierda", config.catalogo_respaldo).codigo, "3");
  assert.equal(interpretar_texto_local("prende la luz led", config.catalogo_respaldo).codigo, "11");
  assert.equal(interpretar_texto_local("no retrocedas", config.catalogo_respaldo).valido, false);
  assert.equal(interpretar_texto_local("avanza y gira a la derecha", config.catalogo_respaldo).valido, false);
});

test("5. Máquina de estados exige confirmación humana y evita doble envío", async () => {
  const enviados = [];
  const ctrl = new VoiceCommandController({
    async enviar_comando(id_comando) {
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: enviados.length };
    }
  });
  ctrl.iniciar();
  assert.equal(ctrl.estado_actual, ESTADOS_VOZ.DESARMADO);
  assert.equal(ctrl.modo_local, true);
  assert.equal(ctrl.armado, false);

  ctrl.establecer_disponibilidad_red({ api: true, ws: true, ia: true });
  assert.equal(ctrl.establecer_armado(true), true);

  ctrl.marcar_grabando();
  assert.equal(ctrl.estado_actual, ESTADOS_VOZ.GRABANDO);
  ctrl.marcar_interpretando("gemini");
  assert.equal(ctrl.estado_actual, ESTADOS_VOZ.INTERPRETANDO);

  const prop = validar_propuesta_ia(
    { valido: true, transcripcion: "avanza", codigo: "1", duracion_ms: 700 },
    ctrl.catalogo,
    config.control_seguro
  );
  assert.equal(ctrl.recibir_propuesta(prop), true);
  assert.equal(ctrl.estado_actual, ESTADOS_VOZ.PROPUESTA);
  assert.deepEqual(enviados, [], "La IA nunca debe ejecutar sin confirmación explícita");

  assert.equal(await ctrl.confirmar_propuesta(), true);
  assert.equal(ctrl.estado_actual, ESTADOS_VOZ.CONFIRMADO);
  assert.deepEqual(enviados, [1]);

  // Segunda confirmación sin nueva propuesta debe fallar sin duplicar
  assert.equal(await ctrl.confirmar_propuesta(), false);
  assert.deepEqual(enviados, [1]);
});

test("6. Pulso acotado en brazo + STOP directo independiente de IA y desarme por caída WSS", async () => {
  const enviados = [];
  const ctrl = new VoiceCommandController({
    async enviar_comando(id_comando) {
      await new Promise((r) => setTimeout(r, 40));
      enviados.push(id_comando);
      return { http_status: 201, comando: `CMD_${id_comando}`, codigo: id_comando, id_historial: enviados.length };
    }
  });
  ctrl.iniciar();
  ctrl.establecer_disponibilidad_red({ api: true, ws: true, ia: true });
  assert.equal(ctrl.establecer_armado(true), true);

  const prop_brazo = validar_propuesta_ia(
    { valido: true, transcripcion: "sube el brazo", codigo: "6", duracion_ms: 500 },
    ctrl.catalogo,
    config.control_seguro
  );
  ctrl.recibir_propuesta(prop_brazo);
  await ctrl.confirmar_propuesta();
  assert.deepEqual(enviados, [6]);
  assert.notEqual(ctrl.timer_pulso, null);

  // STOP directo cancela pulso antes de esperar 500 ms y envía 9
  await ctrl.detener("STOP directo");
  assert.equal(ctrl.timer_pulso, null);
  assert.deepEqual(enviados, [6, 9]);

  // Nueva orden y caída WSS -> desarma sin reproducción tras reconectar
  ctrl.recibir_propuesta(
    validar_propuesta_ia({ valido: true, transcripcion: "avanza", codigo: "1", duracion_ms: 700 }, ctrl.catalogo)
  );
  await ctrl.confirmar_propuesta();
  ctrl.establecer_disponibilidad_red({ ws: false });
  assert.equal(ctrl.armado, false);
  assert.equal(ctrl.estado_actual, ESTADOS_VOZ.ERROR);
  ctrl.establecer_disponibilidad_red({ ws: true });
  assert.deepEqual(enviados, [6, 9, 1], "Al reconectar WSS no debe reenviar comandos pendientes");
});

test("7. Palabra clave 'Gemi': exige activación cuando está activa y filtra negaciones", () => {
  const sin_wake = interpretar_texto_local("avanza hacia adelante", config.catalogo_respaldo, {
    requerir_wake_word: true
  });
  assert.equal(sin_wake.valido, false);

  const solo_gemi = interpretar_texto_local("Gemi", config.catalogo_respaldo, { requerir_wake_word: true });
  assert.equal(solo_gemi.valido, false);

  const con_gemi = interpretar_texto_local("Oye Gemi, sube el brazo", config.catalogo_respaldo, {
    requerir_wake_word: true
  });
  assert.equal(con_gemi.valido, true);
  assert.equal(con_gemi.codigo, "6");

  const gemi_neg = interpretar_texto_local("Gemi, no avances", config.catalogo_respaldo, {
    requerir_wake_word: true
  });
  assert.equal(gemi_neg.valido, false);

  const wake = extraer_orden_wake_word("Hey Gemini, retrocede");
  assert.equal(wake.detectada, true);
  assert.equal(wake.accion, "retrocede");
});

test("8. Peticiones complejas de dirección contraria e indirectas con 'Gemi'", () => {
  const r_atras = interpretar_texto_local(
    "Gemi, ve a la dirección contraria de adelante",
    config.catalogo_respaldo,
    { requerir_wake_word: true }
  );
  assert.equal(r_atras.valido, true);
  assert.equal(r_atras.codigo, "2");

  const r_baja = interpretar_texto_local(
    "Gemi, haz lo contrario de subir el brazo",
    config.catalogo_respaldo,
    { requerir_wake_word: true }
  );
  assert.equal(r_baja.valido, true);
  assert.equal(r_baja.codigo, "5");

  const r_izq = interpretar_texto_local(
    "Gemi, ve al lado contrario de la derecha",
    config.catalogo_respaldo,
    { requerir_wake_word: true }
  );
  assert.equal(r_izq.valido, true);
  assert.equal(r_izq.codigo, "8");

  const r_luz = interpretar_texto_local("Gemi, está muy oscuro alumbra", config.catalogo_respaldo, {
    requerir_wake_word: true
  });
  assert.equal(r_luz.valido, true);
  assert.equal(r_luz.codigo, "11");
});

test("9. Variantes fonéticas multi-voz para 'Gemi' (Jimmy, Jenny, Géminis, Yemi, Demi)", () => {
  const r_jimmy = interpretar_texto_local("Jimmy, avanza", config.catalogo_respaldo, {
    requerir_wake_word: true,
    palabra_clave: "gemi"
  });
  assert.equal(r_jimmy.valido, true);
  assert.equal(r_jimmy.codigo, "1");

  const r_jenny = interpretar_texto_local("Jenny sube el brazo", config.catalogo_respaldo, {
    requerir_wake_word: true,
    palabra_clave: "gemi"
  });
  assert.equal(r_jenny.valido, true);
  assert.equal(r_jenny.codigo, "6");

  const r_geminis = interpretar_texto_local(
    "Oye Géminis, ve a la dirección contraria de adelante",
    config.catalogo_respaldo,
    { requerir_wake_word: true, palabra_clave: "gemi" }
  );
  assert.equal(r_geminis.valido, true);
  assert.equal(r_geminis.codigo, "2");
});

test("10. Palabras clave seleccionables alternativas (Robot, Grúa, Alfa)", () => {
  const r_robot = interpretar_texto_local("Robot, avanza", config.catalogo_respaldo, {
    requerir_wake_word: true,
    palabra_clave: "robot"
  });
  assert.equal(r_robot.valido, true);
  assert.equal(r_robot.codigo, "1");

  const r_grua = interpretar_texto_local("Grúa, retrocede", config.catalogo_respaldo, {
    requerir_wake_word: true,
    palabra_clave: "grua"
  });
  assert.equal(r_grua.valido, true);
  assert.equal(r_grua.codigo, "2");

  const r_alfa = interpretar_texto_local("Alfa, baja el brazo", config.catalogo_respaldo, {
    requerir_wake_word: true,
    palabra_clave: "alfa"
  });
  assert.equal(r_alfa.valido, true);
  assert.equal(r_alfa.codigo, "5");

  const r_mismatch = interpretar_texto_local("Gemi, avanza", config.catalogo_respaldo, {
    requerir_wake_word: true,
    palabra_clave: "robot"
  });
  assert.equal(r_mismatch.valido, false);
});

test("11. Frases naturales en español coloquial y modos opuestos sin repetir sustantivos", () => {
  const opts = { requerir_wake_word: true, palabra_clave: "robot" };
  assert.equal(interpretar_texto_local("Robot, ve para adelante", config.catalogo_respaldo, opts).codigo, "1");
  assert.equal(interpretar_texto_local("Robot, a la izquierda", config.catalogo_respaldo, opts).codigo, "8");
  assert.equal(interpretar_texto_local("Robot, voltea a la derecha", config.catalogo_respaldo, opts).codigo, "7");
  assert.equal(interpretar_texto_local("Robot, párate", config.catalogo_respaldo, opts).codigo, "9");
  assert.equal(interpretar_texto_local("Robot, para", config.catalogo_respaldo, opts).codigo, "9");
  assert.equal(interpretar_texto_local("Robot, regresa", config.catalogo_respaldo, opts).codigo, "2");
  assert.equal(interpretar_texto_local("Robot, arriba", config.catalogo_respaldo, opts).codigo, "6");
  assert.equal(interpretar_texto_local("Robot, al otro lado de la derecha", config.catalogo_respaldo, opts).codigo, "8");
  assert.equal(interpretar_texto_local("Robot, lo opuesto de subir", config.catalogo_respaldo, opts).codigo, "5");
});

for (const t of pruebas) {
  try {
    await t.fn();
    aprobadas += 1;
    console.log(`[PASS] ${t.nombre}`);
  } catch (err) {
    console.error(`[FAIL] ${t.nombre}: ${err.message}`);
    process.exitCode = 1;
  }
}
console.log(`\nResultado final Voz IA 5.3: ${aprobadas}/${total} pruebas aprobadas.`);

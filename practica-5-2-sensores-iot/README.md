# Práctica 5.2 · Electrónica Sensorial para IoT

Aplicación web móvil independiente (**HTML5, CSS3, Bootstrap 5, Bootstrap Icons y JavaScript ES6+ modular sin frameworks**) que lee el giroscopio (`DeviceOrientationEvent`) y acelerómetro (`DeviceMotionEvent`) del teléfono en tiempo real para controlar virtualmente la unidad **Excavator 3000** (`id_vehiculo: 1`) contra el backend FastAPI + Amazon RDS + WebSockets (WSS) en AWS EC2.

---

## 1. Arquitectura y Flujo de Datos

```text
Teléfono (DeviceOrientationEvent + DeviceMotionEvent)
   └─▶ sensor-manager.js (permisos iOS/Android, contexto HTTPS, marcas monotónicas)
         ├─▶ orientation-engine.js (puro: pantalla, Alpha circular -180..180°, EMA, histéresis)
         └─▶ shake-engine.js (puro: estimación de gravedad, proyección vertical al mundo, 2 fases + bloqueo)
               └─▶ command-controller.js (DESARMADO|LOCAL|ARMADO|ENVIANDO|ERROR, dead-man switch, 250 ms)
                     ├─▶ api-client.js + adaptador DIP ─▶ POST /movimientos (AWS EC2 / RDS)
                     └─▶ ws-client.js ◀─ WSS /ws/vehiculos/1 (confirmación en vivo y Postman)
```

---

## 2. Árbol de Archivos

```text
practica-5-2-sensores-iot/
├── index.html                  # Interfaz móvil Retro-Tech (3D, brújula, burbuja, hold-to-enable, LCD)
├── assets/
│   └── favicon.svg             # Icono vectorial del sistema sensorial
├── css/
│   └── styles.css              # Diseño responsivo mobile-first, Isla Dinámica y controles táctiles
├── js/
│   ├── config.js               # Contratos reales AWS/WSS, umbrales ajustables y mapa de gestos
│   ├── sensor-manager.js       # Lectura real (requestPermission HTTPS) + simulador local de escritorio
│   ├── orientation-engine.js   # Motor puro de inclinación/rotación angular (sin DOM/red)
│   ├── shake-engine.js         # Motor puro de sacudida vertical y gravedad estimada (sin DOM/red)
│   ├── command-controller.js   # Máquina de estados, habilitación mantenida, pulso 500 ms y STOP
│   ├── api-client.js           # Cliente REST Fetch + crear_adaptador_comandos_rest (DIP)
│   ├── ws-client.js            # Cliente WSS con reconexión exponencial y límite de intentos
│   ├── ui.js                   # Renderizado seguro (textContent), gráficos SVG e Isla Dinámica
│   └── app.js                  # Orquestador principal y eventos de ciclo de vida
├── tests/
│   └── sensor-engines.test.js  # 11 pruebas unitarias en Node.js
├── .gitignore
└── README.md
```

---

## 3. Contratos Reales AWS Verificados

- **API Base HTTPS:** `https://3.214.170.24.nip.io`
- **Swagger / OpenAPI:** `https://3.214.170.24.nip.io/docs`
- **WebSocket WSS:** `wss://3.214.170.24.nip.io/ws/vehiculos/1`
- **Envío de comandos (`POST /movimientos`):**
  ```json
  { "id_vehiculo": 1, "id_comando": 1, "origen": "WEB-SENSORES-5.2" }
  ```
- **Nota:** La aceptación HTTP `201` y el evento WSS `movimiento_individual` confirman la recepción del servidor y registro en RDS; **no representan ejecución física** sobre motores reales (el hardware permanece desconectado).

---

## 4. Tabla de Gestos Sensoriales, Códigos y Umbrales Iniciales

| Gesto / Control | Eje / Condición | Umbral inicial | Código | Comando RDS |
| :--- | :--- | :--- | :---: | :--- |
| Postura centrada / soltar botón | Dentro de zona muerta | `±10°` orugas · `±15°` cabina | `9` | `DETENER` |
| Inclinar hacia delante | `Δ Beta` negativo | Activar `≤ -16°` (hist. `3°`, `250 ms`) | `1` | `AVANZAR` |
| Inclinar hacia atrás | `Δ Beta` positivo | Activar `≥ +16°` (hist. `3°`, `250 ms`) | `2` | `RETROCEDER` |
| Inclinar lateral izquierda | `Δ Gamma` negativo | Activar `≤ -16°` (hist. `3°`, `250 ms`) | `8` | `GIRAR_IZQUIERDA` |
| Inclinar lateral derecha | `Δ Gamma` positivo | Activar `≥ +16°` (hist. `3°`, `250 ms`) | `7` | `GIRAR_DERECHA` |
| Rotar horizontalmente izq. | `Δ Alpha` circular | Activar `≥ +22°` (hist. `4°`, `250 ms`) | `3` | `GIRAR_PALANCA_IZQUIERDA` |
| Rotar horizontalmente der. | `Δ Alpha` circular | Activar `≤ -22°` (hist. `4°`, `250 ms`) | `4` | `GIRAR_PALANCA_DERECHA` |
| Sacudida vertical arriba | Impulso `+` + freno `-` | `≥ 5.0 m/s²`, `100–300 ms`, bloq. `800 ms`, pulso `500 ms` -> `9` | `6` | `SUBIR_BRAZO` |
| Sacudida vertical abajo | Impulso `-` + freno `+` | `≥ 5.0 m/s²`, `100–300 ms`, bloq. `800 ms`, pulso `500 ms` -> `9` | `5` | `BAJAR_BRAZO` |
| Botones táctiles auxiliares | LED / Sonido / 90° / 360° / Brazo | Pulsación directa | `11, 10, 13, 14, 15, 6, 5` | Catálogo real |

---

## 5. Compatibilidad Android / iOS y Permisos

- **Contexto HTTPS obligatorio:** Los navegadores móviles bloquean `DeviceOrientationEvent` y `DeviceMotionEvent` fuera de `https://` (por eso se publica en **GitHub Pages**).
- **iOS (Safari / Chrome en iPhone):** Requiere pulsar explícitamente **Activar Sensores** para disparar `DeviceOrientationEvent.requestPermission()` y `DeviceMotionEvent.requestPermission()`. En *Ajustes → Safari*, debe estar habilitado *Acceso a movimiento y orientación*.
- **Android (Chrome / Edge / Samsung Internet):** Normalmente entrega lecturas directamente en HTTPS sin modal adicional; algunos modelos económicos omiten `acceleration` lineal y entregan solo `accelerationIncludingGravity`, caso cubierto por `estimar_aceleracion_lineal()` (si no es fiable, las sacudidas se deshabilitan automáticamente y quedan resaltados los botones táctiles `Subir brazo` / `Bajar brazo`).

---

## 6. Pruebas Locales, Unitarias y Verificación WSS

1. **Pruebas unitarias (11 suites en Node.js):**
   ```bash
   node practica-5-2-sensores-iot/tests/sensor-engines.test.js
   ```
2. **Prueba en escritorio (Live Server):** Abre `practica-5-2-sensores-iot/index.html` y despliega **Simulador de escritorio, umbrales y bitácora** (opera claramente identificado como *Simulación local* sin red).
3. **Verificación WSS externa en Postman:**
   - Crea una petición **WebSocket** hacia `wss://3.214.170.24.nip.io/ws/vehiculos/1`.
   - Desde tu teléfono en la URL HTTPS de GitHub Pages: pulsa **Activar Sensores** → **Calibrar** → desactiva *Modo Local* y activa *Enviar a AWS* → mantén presionado el botón de habilitación → realiza inclinaciones, rotaciones, sacudidas (comprobando el evento del movimiento y el `DETENER` automático a los 500 ms) y finalmente suelta para validar el `DETENER`.

---

## 7. Checklist de Seguridad

- [x] Sin secretos, claves AWS, contraseñas de RDS ni tokens privilegiados en el repositorio.
- [x] Sin acceso directo a MySQL desde el navegador; todo fluye por REST HTTPS (`POST /movimientos`) y WSS.
- [x] Las lecturas crudas de giroscopio y acelerómetro se procesan localmente; solo se envían comandos validados.
- [x] Toda actualización remota de UI usa `textContent` (sin `innerHTML`).
- [x] Inicia en modo `LOCAL` y estado `DESARMADO`; habilitación mantenida obligatoria, retorno a neutral y desarme + STOP ante pérdida de sensores, caída WSS, error HTTP o pantalla oculta.

---

## 8. Publicación en GitHub Pages

1. Crea un repositorio nuevo e independiente en GitHub y sube exclusivamente el contenido de esta carpeta `practica-5-2-sensores-iot/` en la raíz de la rama `main`.
2. En GitHub ve a **Settings → Pages**.
3. En **Source** elige **Deploy from a branch**, selecciona la rama **`main`** y la carpeta **`/ (root)`**, y pulsa **Save**.
4. Espera ~1 minuto, abre la URL `https://<usuario>.github.io/<repo>/` desde tu teléfono y verifica que el backend permita ese origen en `CORS_ORIGINS` (actualmente incluye `https://andres0524e.github.io` además de orígenes locales).

---

## 9. Guía de Integración Futura en `CONTROL` (Sin Duplicar Lógica)

Cuando se incorpore este módulo sensorial dentro de la aplicación principal `CONTROL` junto al joystick virtual (4.1) y visión por computadora (5.1):

1. **Reutilización sin duplicación:** Copiar `orientation-engine.js`, `shake-engine.js`, `sensor-manager.js` y `command-controller.js` dentro de `assets/js/sensores/`, pasando un adaptador creado con `crear_adaptador_comandos_rest(api_client_control)` sobre el `ApiClient` ya autenticado (JWT/Guest) de `CONTROL`.
2. **Selección exclusiva de fuente de control:** Exponer un selector único de entrada activa (`"JOYSTICK" | "GESTOS_CV" | "SENSORES_MOVIL"`).
3. **Paro obligatorio al cambiar:** Al conmutar entre cualquier fuente de control, invocar inmediatamente `ejecutar_detener_prioritario("Cambio de fuente de control")` y desarmar la fuente saliente antes de activar la entrante, evitando órdenes concurrentes sobre `Excavator 3000`.

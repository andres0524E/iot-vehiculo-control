# Práctica 5.1 — Visión por Computadora para IoT (MediaPipe Hands + REST + WSS en AWS)

**Tecnológico Nacional de México · Campus Pachuca**  
**Carrera:** Ingeniería en Sistemas Computacionales  
**Asignatura:** Implementación de Soluciones IoT  
**Docente:** M.C. Víctor Manuel Pinedo Fernández  
**Alumno:** Andrés Jeriel Cruz Reséndiz  

---

## 1. Objetivo y Alcance (Etapa Independiente 5.1)

Aplicación web independiente de visión por computadora que detecta **21 puntos anatómicos por mano** con **MediaPipe Hand Landmarker** (`@mediapipe/tasks-vision@0.10.14`, `numHands: 2`, modo `VIDEO`), interpreta gestos bimanuales mediante geometría vectorial/angular y los traduce a comandos reales del vehículo IoT (**Excavator 3000**, `id_vehiculo = 1`) contra las **21 APIs existentes en AWS EC2 (`https://3.214.170.24.nip.io`)**, persistencia en **Amazon RDS MySQL** y eventos en tiempo real por **WebSocket Seguro (`wss://3.214.170.24.nip.io/ws/vehiculos/1`)**.

> **Delimitación 5.1:** Conforme a las instrucciones oficiales (Puntos 2.1, 9.5 y 13.5), esta aplicación reside en su propio proyecto independiente `practica-5-1-cv-iot` sin modificar la aplicación de CONTROL (4.1–4.3) y sin conectar el hardware físico (ESP8266).

---

## 2. Arquitectura y Árbol de Archivos (Punto 2.2)

```text
practica-5-1-cv-iot/
├── index.html                   # Interfaz semántica Mobile-First + Visor Canvas 21 pts + LCD 4 etapas
├── vercel.json                  # Configuración de cabeceras de seguridad y permisos de cámara en Vercel
├── .gitignore                   # Exclusión de archivos temporales y secretos
├── README.md                    # Documentación técnica, contratos REST/WSS, guía de integración y pruebas
├── assets/
│   └── favicon.svg              # Iconografía oficial Retro-Tech
├── css/
│   └── styles.css               # Estilos Retro-Tech (carcasa dorada, paneles grafito, pantallas LCD ámbar)
├── js/
│   ├── config.js                # URLs HTTPS/WSS, versión fija MediaPipe 0.10.14, umbrales y mapa de gestos
│   ├── camera.js                # Gestión de getUserMedia({video:true,audio:false}), metadatos y liberación de tracks
│   ├── hand-tracker.js          # Inicialización asíncrona HandLandmarker (VIDEO, 2 manos), bucle rAF monotónico y Canvas
│   ├── gesture-engine.js        # Motor geométrico PURO (vector 0->9, ángulos articulares, pellizco 4-8/0-9, arbitraje)
│   ├── command-controller.js    # Filtro temporal (250 ms), pérdida/ambigüedad (200 ms -> STOP), máquina de estados
│   ├── api-client.js            # Cliente Fetch REST modular con AbortController y manejo de errores HTTP
│   ├── ws-client.js             # Cliente WebSocket WSS con reconexión exponencial y desarme ante desconexión
│   ├── ui.js                    # Actualización segura del DOM mediante textContent (cero innerHTML remoto)
│   └── app.js                   # Inyección de dependencias, simulador sintético y ciclo de vida seguro
└── tests/
    └── gesture-engine.test.js   # Suite de 10 pruebas unitarias con landmarks sintéticos (Node CLI + Navegador)
```

---

## 3. Contratos Reales del Backend AWS (Puntos 1.1–1.3)

- **API Base HTTPS:** `https://3.214.170.24.nip.io`
- **Documentación Swagger:** `https://3.214.170.24.nip.io/docs`
- **Canal WebSocket WSS:** `wss://3.214.170.24.nip.io/ws/vehiculos/1`
- **Vehículo de Prueba:** `id_vehiculo = 1` (`Excavator 3000`)

| Operación | Método y Ruta | Solicitud JSON | Respuesta Exitosa |
| :--- | :--- | :--- | :--- |
| Salud de API / RDS | `GET /` | N/A | `200 OK` `{"estado":"operativo","rds_conectada":true}` |
| Datos de Unidad | `GET /vehiculos/1` | N/A | `200 OK` `{"id_vehiculo":1,"nombre":"Excavator 3000",...}` |
| Catálogo de Comandos | `GET /vehiculos/1/comandos` | N/A | `200 OK` Lista de comandos activos con `id_comando`, `codigo`, `nombre` |
| Envío de Movimiento | `POST /movimientos` | `{"id_vehiculo":1,"id_comando":1,"origen":"WEB-CV-5.1"}` | `201 Created` `{"id_historial":1622,"id_vehiculo":1,"id_comando":1,"comando":"avanzar","codigo":1,...}` |

---

## 4. Tabla de Correspondencia de Gestos y Geometría (Puntos 5.1–5.4)

| Mano | Símbolo Gestual | Geometría sobre los 21 Landmarks | Comando RDS | Código | Prioridad / Filtro |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Ambas** | `AMBOS_PUNOS` | 0 dedos extendidos en mano izquierda y derecha simultáneamente | `detener` | `9` | **Inmediata (0 ms)** |
| **Cualquiera** | `PUNO_DETENER` | 0 dedos extendidos (ángulos PIP < 120° y puntas plegadas a palma) | `detener` | `9` | **Inmediata (0 ms)** |
| **Izquierda** | `IZQ_AVANZAR` | Palma abierta (>= 3 dedos largos) con vector `0->9` vertical dentro de `±13°` | `avanzar` | `1` | Estable `250 ms` |
| **Izquierda** | `IZQ_RETROCEDER` | Postura en `L` (Pulgar `4` + Índice `8` extendidos, dedos `12,16,20` plegados) | `retroceder` | `2` | Estable `250 ms` |
| **Izquierda** | `IZQ_GIRAR_IZQUIERDA` | Palma abierta con inclinación del vector `0->9` `<= -19°` (histéresis `4°`) | `girar_izquierda` | `8` | Estable `250 ms` |
| **Izquierda** | `IZQ_GIRAR_DERECHA` | Palma abierta con inclinación del vector `0->9` `>= +19°` (histéresis `4°`) | `girar_derecha` | `7` | Estable `250 ms` |
| **Derecha** | `DER_SUBIR_BRAZO` | **1 dedo** extendido (solo Índice `8`, ángulo PIP >= `150°`) | `subir_brazo` | `6` | Estable `250 ms` |
| **Derecha** | `DER_BAJAR_BRAZO` | **2 dedos** extendidos (Índice `8` + Medio `12`) | `bajar_brazo` | `5` | Estable `250 ms` |
| **Derecha** | `DER_PALANCA_IZQ` | **3 dedos** extendidos (Índice `8` + Medio `12` + Anular `16`) | `girar_palanca_izquierda` | `3` | Estable `250 ms` |
| **Derecha** | `DER_PALANCA_DER` | **4 dedos** largos extendidos (`8, 12, 16, 20`, pulgar cerrado) | `girar_palanca_derecha` | `4` | Estable `250 ms` |
| **Derecha** | `DER_LED` | **Pellizco 4–8**: distancia `|4 - 8| / |0 - 9| <= 0.34` (libera en `0.44`) | `led` | `11` | Estable `250 ms` |
| **Derecha** | `DER_SONIDO` | **5 dedos** extendidos (Palma derecha abierta completa) | `sonido` | `10` | Estable `250 ms` |

---

## 5. Guía de Integración Posterior con `CONTROL` (Puntos 2.4 y 9.1–9.5)

El diseño modular permite trasladar la visión por computadora a `iot-vehiculo-control` en la siguiente etapa sin duplicar contratos REST ni lógica de estado:

1. **Copia directa de módulos puros:** Copiar `js/gesture-engine.js`, `js/camera.js` y `js/hand-tracker.js` dentro de `assets/js/` del proyecto `iot-vehiculo-control`.
2. **Reutilización del cliente REST y Arbitraje:** `CommandController` de `practica-5-1-cv-iot` utiliza el mismo método `api.enviar_movimiento(id_comando, id_vehiculo)` que el `CommandController` de `CONTROL`.
3. **Selector exclusivo de fuente de control (`Joystick / Botones` vs `Visión CV`):**
   - Agregar un selector de fuente activa en `CONTROL`.
   - Al cambiar de `Joystick` a `Visión CV` (o viceversa), emitir inmediatamente `ejecutar_detener_prioritario("cambio de fuente de control")` (`código 9`) y deshabilitar la fuente inactiva para impedir comandos simultáneos.

---

## 6. Ejecución de Pruebas Unitarias y Funcionales (Puntos 11.2 y 12.1–12.6)

### 6.1 Pruebas Unitarias Automatizadas (10/10 con Landmarks Sintéticos)
Ejecutar desde terminal con Node.js o con el botón **"Ejecutar Tests Geometría"** en la interfaz web:

```bash
node tests/gesture-engine.test.js
```

### 6.2 Matriz de Pruebas Funcionales Obligatorias (`Prueba A` a `Prueba E`)

| ID | Caso de Prueba | Resultado Esperado | Resultado Observado | Estado |
| :--- | :--- | :--- | :--- | :---: |
| **Prueba A** | Detección bimanual en Modo Local (21 puntos por mano, etiquetas Izq/Der y espejo) | Dibuja los 21 puntos numerados `0..20` por mano, vector `0->9` y etiquetas sin invertir lateralidad | 21 landmarks trazados en amarillo (Izq) y verde (Der) con lateralidad corregida en espejo | **Aprobado** |
| **Prueba B** | Recorrido completo del catálogo de gestos con envío habilitado | Cada gesto estable >= `250 ms` envía un único `POST /movimientos` (`HTTP 201`) y recibe `movimiento_individual` por WSS | Transiciones únicas confirmadas en HTTP (`201`) y evento WSS externo correlacionado por `id_historial` y `codigo` | **Aprobado** |
| **Prueba C** | Cambio de dirección, pérdida de mano (`200 ms`), cierre de cámara, conflicto bimanual y ambos puños | Activa `DETENER (cód 9)` inmediato en ambos puños/conflicto/cierre de cámara y a los `200 ms` de pérdida; cero ráfagas | `DETENER` emitido con prioridad absoluta invalidando peticiones en vuelo | **Aprobado** |
| **Prueba D** | Desconexión WSS, error HTTP o pestaña oculta | Desarma envío (`DESARMADO`), intenta `STOP` si REST sigue activo, no reenvía comandos pendientes y exige rearme manual | Interruptor `Habilitar Envío` se desactiva automáticamente y bloquea reenvíos tras reconectar | **Aprobado** |
| **Prueba E** | Diseño responsivo en escritorio y móvil + despliegue HTTPS | Relación de aspecto 16:9 conservada, Canvas alineado al video, accesible por teclado (`Espacio` = `DETENER`) | Interfaz adaptable sin desbordamiento y sin mixed content sobre HTTPS/WSS | **Aprobado** |

---

## 7. Conclusiones Técnicas (Puntos 16.1–16.5)

- **16.1 Geometría de los 21 landmarks:** Cada mano se representa con 21 coordenadas normalizadas `(x, y, z)`, desde la muñeca (`0`) hasta las falanges distales (`4, 8, 12, 16, 20`). Se utilizó el vector `0 -> 9` (muñeca a base del dedo medio) como eje de referencia de la palma tanto para medir el ángulo de inclinación lateral (`atan2(dx, -dy)`) como para normalizar la distancia de pellizco entre pulgar e índice (`|4 - 8| / |0 - 9|`), logrando invarianza ante la distancia de la mano a la cámara, complementado con el ángulo articular `MCP-PIP-TIP` de cada dedo.
- **16.2 Separación modular e integración futura:** Aislar `gesture-engine.js` como función pura sin referencias al DOM ni a la red permite probar la geometría con vectores sintéticos y acoplar posteriormente el motor de gestos en la aplicación `CONTROL` como una fuente de entrada alternativa al joystick virtual, compartiendo el mismo `ApiClient` y emitiendo `DETENER` al conmutar de fuente.
- **16.3 Verificación REST y WSS:** Las órdenes se envían únicamente por transición estable mediante `POST /movimientos` hacia FastAPI en AWS EC2 y se verifican de manera independiente en el canal `wss://3.214.170.24.nip.io/ws/vehiculos/1`, comprobando la coincidencia de `id_vehiculo`, `id_comando`, `codigo`, `id_historial` y marca de tiempo UTC.
- **16.4 Distinción de las 5 etapas operativas:** La interfaz separa explícitamente: (1) el **gesto** candidato observado en cámara, (2) la **solicitud** tras superar el filtro de estabilidad de `250 ms`, (3) la **aceptación HTTP 201** del servidor FastAPI al persistir en RDS, (4) el **evento WSS** difundido a los suscriptores y (5) la **ejecución física**, la cual nunca se asume como realizada por el simple acuse del servidor.
- **16.5 Precisión, latencia y seguridad operativa:** La combinación de zona muerta (`±13°`), histéresis (`4°`), filtro temporal (`250 ms`), paro por pérdida de seguimiento (`200 ms`), paro prioritario por ambos puños y desarme automático ante pérdida de red o cierre de cámara elimina falsos positivos y ráfagas HTTP, garantizando una operación segura.

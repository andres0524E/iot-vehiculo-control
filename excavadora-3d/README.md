# Excavator 3000 — Gemelo Digital 3D (Carpeta Independiente)

Módulo 3D en Three.js inspirado en la excavadora RC 1/64 (`970`), diseñado para probarse de forma aislada antes de integrarse a la aplicación principal.

## Cómo reacciona a todos los módulos (Control, Voz IA, Sensores, Gestos, Demos)
- Se conecta automáticamente al WebSocket real de AWS (`wss://3.214.170.24.nip.io/ws/vehiculos/1`) y consulta `GET /vehiculos/1/estado` al abrir.
- Cualquier comando enviado desde **Control**, **Voz IA**, **Sensores** o **Gestos** hacia AWS llega por WSS y anima inmediatamente la excavadora 3D, mostrando qué módulo lo originó.
- También soporta `BroadcastChannel("excavator3000-twin-v1")` para futura sincronización local (Modo Local) al integrarlo con la app principal.
- Incluye el panel **Pruebas y Eventos** con todos los 15 comandos del catálogo para probar animaciones localmente (`Solo vista 3D`) o enviarlos a AWS (`Enviar a AWS`).

## Arquitectura modular (lista para integrar después)
- `js/twin-config.js`: URLs, catálogo real de 15 comandos y constantes cinemáticas.
- `js/command-normalizer.js`: normalización de eventos WSS (`movimiento_individual`, `demo_movimiento`, `estado_inicial`) y clasificación de origen.
- `js/excavator-kinematics.js`: cinemática de orugas, torreta, brazo articulado, giros discretos de 90°/360° y auxiliares.
- `js/excavator-model.js`: modelo 3D procedural Three.js con orugas de 28 zapatas, cabina blanca con foco LED real, 4 pistones hidráulicos y calcomanías `970` / `TRUCK`.
- `js/excavator-scene.js`: escena, pista con brújula, montículo de tierra, iluminación IBL y cámara con presets.
- `js/twin-sync.js`: cliente WSS/REST/`BroadcastChannel`.
- `js/app.js`: controlador de vista independiente.

## Verificación
```bash
node excavadora-3d/tests/kinematics.test.js
```

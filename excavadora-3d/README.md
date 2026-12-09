# Excavator 3000 — Gemelo Digital 3D (Actividad 5.4)

Módulo 3D interactivo en Three.js modelado a partir de las fotografías reales de la excavadora RC 1/64 (`970 TOP` / `SUPER POWER TRUCK`) e integrado dentro de la aplicación web **CONTROL** (`Control`, `Gestos`, `Sensor`, `Voz IA` y `Monitoreo`), además de conservar un visor independiente en `excavadora-3d/`.

## Arquitectura Modular
- `../assets/js/twin3d-host.js`: Anfitrión WebGL único compartido entre las 5 pestañas (`Control`, `Gestos`, `Sensor`, `Voz IA`, `Monitoreo`), con deduplicación por `id_historial`, rechazo de eventos WSS obsoletos, paro visual al perder WSS, paro visual al cambiar entre pestañas de control, FPS en vivo, etiqueta `Pose estimada` y pantalla completa.
- `js/twin-config.js`: Endpoints reales (`https://3.214.170.24.nip.io` / `wss://...`), catálogo real de 15 comandos y constantes cinemáticas.
- `js/command-normalizer.js`: Normalización de eventos WSS (`movimiento_individual`, `demo_movimiento`, `demo_fin`, `demo_cancelada`, `estado_inicial`), clasificación de origen (`Control`, `Gestos`, `Sensores`, `Voz IA`, `Demo`) y rechazo seguro de tramas inválidas.
- `js/excavator-kinematics.js`: Cinemática determinista centrada en plataforma rodante (banda con `groundScroll`, contrarrotación de orugas, giro independiente de torreta, articulación del brazo de 3 eslabones, giros discretos de 90°/360°, auxiliares `LED`/`SONIDO` sin detener el movimiento activo y prioridad absoluta de `DETENER`).
- `js/excavator-model.js`: Modelo procedural PBR fiel a las fotografías (`970 TOP`, `TRUCK`, cabina blanca con jaula FOPS y LED en techo, 28 zapatas por oruga, eslabón `H`, 4 pistones hidráulicos articulados y ondas visuales).
- `js/excavator-scene.js`: Cúpula crepuscular, patio arenoso compactado, banda rodante alineada al rumbo, anillo de brújula y utilería *low-poly*.

## Jerarquía Cinemática de Nodos (Three.js)
```
excavator_root
├── chassis
│   ├── track_left   (28 zapatas + 2 ruedas)
│   └── track_right  (28 zapatas + 2 ruedas)
└── turret_pivot     (giro vertical Y independiente)
    ├── cab          (cabina blanca, jaula FOPS, foco LED)
    └── boom_pivot   (pluma principal)
        └── stick_pivot   (antebrazo)
            └── bucket_pivot (cucharón + 5 dientes + eslabón H)
```

## Límites Articulares y Pose Inicial Estimada
| Articulación | Nodo | Eje | Pose Inicial | Mínimo | Máximo | Velocidad |
|---|---|---|---|---|---|---|
| Chasis (banda) | `excavator_root` | Lineal en plataforma | `0.0` | Centrado (`0,0`) | Centrado (`0,0`) | `1.85 u/s` |
| Giro chasis | `excavator_root` | `Y` | `0°` | `-∞` | `+∞` | `1.25 rad/s` (71.6°/s) |
| Torreta / Cabina | `turret_pivot` | `Y` | `0°` | `-∞` | `+∞` | `1.45 rad/s` (83.1°/s) |
| Brazo (`armProgress`) | `boom/stick/bucket` | `X` | `0.45` (45%) | `0.00` (bajo) | `1.00` (alto) | `0.68 /s` |
| Boom / Stick / Bucket | `boom_pivot`.. | `X` | `-0.14 / -0.08 / +0.30 rad` | `+0.22 / -0.42 / -0.22 rad` | `-0.52 / +0.28 / +0.78 rad` | Interpolado |

> **Nota de telemetría y medidas:** Las proporciones del modelo 3D se reconstruyeron visualmente a partir de las fotografías de la excavadora física 1/64 (`970`), y debido a que el microcontrolador no envía encoders ni sensores de ángulo por telemetría, el HUD muestra explícitamente **`Pose estimada`**.

## Tabla del Catálogo Real (15 Comandos)
| Código | `id_comando` | Comando RDS | Animación 3D en su lugar |
|---:|---:|---|---|
| `1` | `1` | `AVANZAR` | Orugas giran adelante, polvo trasero, piso rodante y flechas ámbar |
| `2` | `2` | `RETROCEDER` | Orugas en reversa, luz trasera roja, piso rodante y flechas naranja |
| `3` | `3` | `GIRAR_PALANCA_IZQUIERDA` | Gira torreta/cabina a la izquierda (`+Y`) con aro azul; chasis fijo |
| `4` | `4` | `GIRAR_PALANCA_DERECHA` | Gira torreta/cabina a la derecha (`-Y`) con aro azul; chasis fijo |
| `5` | `5` | `BAJAR_BRAZO` | Articula boom, stick, cucharón y pistones hacia abajo (`armProgress -> 0`) |
| `6` | `6` | `SUBIR_BRAZO` | Articula boom, stick, cucharón y pistones hacia arriba (`armProgress -> 1`) |
| `7` | `7` | `GIRAR_DERECHA` | Contrarrotación de orugas hacia la derecha (`-Y`) con aro verde |
| `8` | `8` | `GIRAR_IZQUIERDA` | Contrarrotación de orugas hacia la izquierda (`+Y`) con aro verde |
| `9` | `9` | `DETENER` | Paro prioritario inmediato de cualquier animación o demo |
| `10` | `10` | `SONIDO` | 3 ondas expansivas doradas en cabina + claxon Web Audio |
| `11` | `11` | `LED` | Enciende/apaga el foco LED superior y haz de luz frontal |
| `12` | `12` | `DEMO_SOFTWARE` | Secuencia demo local o seguimiento paso a paso por WSS |
| `13` | `17` | `giro 90 izq` | Giro discreto suavizado de `+90°` con autodetección al concluir |
| `14` | `18` | `giro 90 der` | Giro discreto suavizado de `-90°` con autodetección al concluir |
| `15` | `19` | `vuelta 360` | Vuelta completa suavizada de `360°` con autodetección al concluir |

## Pruebas
```bash
node excavadora-3d/tests/kinematics.test.js
```

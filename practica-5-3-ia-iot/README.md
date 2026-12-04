# Práctica 5.3 · IA para IoT (Control por Voz con Gemini y Groq)

Aplicación web móvil responsiva independiente (**HTML5, CSS3, Bootstrap 5, JavaScript ES6+**) más servicio auxiliar **Python / FastAPI** que captura instrucciones en español por micrófono, interpreta la intención con **Google Gemini** o **Groq (Whisper + Chat JSON)**, valida estrictamente el JSON contra el catálogo real de **Excavator 3000** (`id_vehiculo: 1`), exige confirmación explícita humana y envía órdenes por REST (`POST /movimientos`) hacia AWS EC2 + Amazon RDS + WebSockets (`WSS`), manteniendo el vehículo físico desconectado.

---

## 1. Arquitectura y Flujo de Datos

```text
Teléfono (HTTPS: GitHub Pages / Vercel)
  └─▶ audio-manager.js (getUserMedia + MediaRecorder <= 8s, <= 2MB, onda en canvas)
        └─▶ ai-client.js ─▶ POST /voice/interpret (Servicio Auxiliar FastAPI EC2 :8001)
                              ├─▶ ProveedorGemini (google-genai multimodal audio -> JSON)
                              └─▶ ProveedorGroq (whisper-large-v3-turbo -> llama-3.3 JSON)
                                    └─▶ schemas.py (Pydantic + catálogo real + anti-negación/multiorden)
        ◀─ Propuesta JSON {valido, transcripcion, codigo, duracion_ms}
        └─▶ command-controller.js (Confirmar humano obligatorio; DETENER directo sin IA)
              ├─▶ api-client.js + adaptador DIP ─▶ POST /movimientos (21 APIs existentes / RDS)
              └─▶ ws-client.js ◀─ WSS /ws/vehiculos/1 (confirmación en vivo y Postman)
```

---

## 2. Árbol de Archivos

```text
practica-5-3-ia-iot/
├── index.html                        # Redirección ligera a ./frontend/
├── .gitignore                        # Ignora .env, .venv/, __pycache__/
├── README.md
├── frontend/
│   ├── index.html                    # Interfaz móvil/escritorio 5.3 (micrófono, onda, JSON, LCD)
│   ├── assets/
│   │   └── favicon.svg
│   ├── css/
│   │   └── styles.css                # Estilo Retro-Tech responsivo y accesible
│   └── js/
│       ├── config.js                 # Contratos reales AWS + URL servicio auxiliar IA + guía
│       ├── audio-manager.js          # Captura getUserMedia, MediaRecorder MIME, 8s/2MB y liberación
│       ├── ai-client.js              # Validación JSON pura + intérprete local + Fetch /voice/*
│       ├── command-controller.js     # Estados DESARMADO|GRABANDO|INTERPRETANDO|PROPUESTA|CONFIRMADO|ERROR
│       ├── api-client.js             # Cliente REST + crear_adaptador_comandos_rest (DIP)
│       ├── ws-client.js              # Cliente WSS con reconexión exponencial y límite
│       ├── ui.js                     # Renderizado seguro (textContent) y gráfica de onda
│       └── app.js                    # Orquestador y eventos de ciclo de vida
├── backend/
│   ├── main.py                       # Servicio auxiliar FastAPI (/voice/health, /voice/interpret)
│   ├── providers.py                  # Adaptadores Gemini (google-genai) y Groq (Whisper + Chat)
│   ├── schemas.py                    # Catálogo real + Pydantic + validaciones deterministas
│   ├── requirements.txt
│   └── .env.example                  # Plantilla sin secretos
└── tests/
    ├── voice-controller.test.js      # Pruebas unitarias JS (Node.js)
    └── test_voice_service.py         # Pruebas unitarias Python (unittest)
```

---

## 3. Contratos Reales AWS + Servicio Auxiliar IA

- **API Principal (21 APIs existentes):** `https://3.214.170.24.nip.io` (Swagger: `/docs`)
- **WebSocket WSS:** `wss://3.214.170.24.nip.io/ws/vehiculos/1`
- **Envío de comandos confirmados (`POST /movimientos`):**
  ```json
  { "id_vehiculo": 1, "id_comando": 6, "origen": "WEB-VOZ-IA-5.3" }
  ```
- **Endpoint auxiliar nuevo (`POST /voice/interpret` en puerto local `8001` detrás de Nginx HTTPS):**
  - Entrada `multipart/form-data`: `audio` (opcional, máx 2 MB / 8 s) o `texto_prueba` (opcional), `proveedor` (`gemini` | `groq`), `duracion_s`.
  - Respuesta: `{ "valido": true, "transcripcion": "sube el brazo", "codigo": "6", "id_comando": 6, "nombre_comando": "SUBIR_BRAZO", "duracion_ms": 750, "motivo": "...", "proveedor": "gemini", "modelo": "gemini-2.5-flash", "latencia_ms": 420 }`.
  - **Importante:** Este endpoint **nunca ejecuta órdenes ni escribe en RDS**; únicamente devuelve una propuesta validada para confirmación humana.

---

## 4. Tutorial Paso a Paso: Obtener API Keys Gratuitas y Desplegar en EC2

> Ambos proveedores ofrecen niveles gratuitos con límites diarios/por minuto (sujetos a cambios del proveedor y sin garantía de uso ilimitado). **No actives facturación ni planes de pago.** Si aparece error HTTP `429`, la interfaz desarma por seguridad e informa cuota agotada.

### A. Clave gratuita de Google Gemini (AI Studio)
1. Entra a `https://aistudio.google.com/apikey` con tu cuenta de Google.
2. Pulsa **Create API Key** en un proyecto gratuito sin facturación asociada.
3. Copia tu clave y guárdala únicamente en `backend/.env` como `GEMINI_API_KEY=...` junto con `GEMINI_MODEL=gemini-2.5-flash`.

### B. Clave gratuita de Groq (Free Plan)
1. Entra a `https://console.groq.com/keys` e inicia sesión (mantén **Free Plan**, no contrates Developer).
2. Crea una clave nueva y guárdala en `backend/.env` como `GROQ_API_KEY=...`.
3. Conserva `GROQ_STT_MODEL=whisper-large-v3-turbo` y `GROQ_CHAT_MODEL=llama-3.3-70b-versatile`.

### C. Instalación y ejecución en AWS EC2 (entorno virtual separado)
```bash
cd ~/iot-vehiculo-control/practica-5-3-ia-iot/backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
nano .env   # Coloca tus claves GEMINI_API_KEY y/o GROQ_API_KEY
uvicorn main:app --host 127.0.0.1 --port 8001
```
Prueba primero Swagger localmente o vía túnel en `http://127.0.0.1:8001/docs` con `GET /voice/health` y `POST /voice/interpret`.

### D. Publicar bajo HTTPS en Nginx existente (sin abrir el puerto 8001 al público)
Agrega estos bloques dentro del `server { listen 443 ssl; ... }` de tu Nginx en EC2:
```nginx
location = /voice/health {
    proxy_pass http://127.0.0.1:8001/voice/health;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}

location = /voice/interpret {
    client_max_body_size 3M;
    proxy_pass http://127.0.0.1:8001/voice/interpret;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_read_timeout 25s;
}
```
Recarga Nginx (`sudo nginx -t && sudo systemctl reload nginx`) sin reiniciar ni alterar tus 21 APIs existentes.

---

## 5. Tabla de Frases en Español y Códigos Reales (`Excavator 3000`)

| Comando RDS | Código | ID Comando | Ejemplos en español | Pulso / Comportamiento |
| :--- | :---: | :---: | :--- | :--- |
| `AVANZAR` | `1` | `1` | "avanza", "mueve adelante" | Continuo hasta `DETENER` |
| `RETROCEDER` | `2` | `2` | "retrocede", "ve atrás" | Continuo hasta `DETENER` |
| `GIRAR_PALANCA_IZQUIERDA` | `3` | `3` | "palanca izquierda", "cabina izquierda" | Continuo hasta `DETENER` |
| `GIRAR_PALANCA_DERECHA` | `4` | `4` | "palanca derecha", "cabina derecha" | Continuo hasta `DETENER` |
| `BAJAR_BRAZO` | `5` | `5` | "baja el brazo", "baja la pala" | Pulso `500–1000 ms` -> `DETENER` |
| `SUBIR_BRAZO` | `6` | `6` | "sube el brazo", "levanta la pala" | Pulso `500–1000 ms` -> `DETENER` |
| `GIRAR_DERECHA` | `7` | `7` | "gira a la derecha" | Continuo hasta `DETENER` |
| `GIRAR_IZQUIERDA` | `8` | `8` | "gira a la izquierda" | Continuo hasta `DETENER` |
| `DETENER` | `9` | `9` | "detente", "alto", "para todo" | Prioritario directo (sin IA) |
| `SONIDO` | `10` | `10` | "toca el claxon", "sonido" | Pulso auxiliar |
| `LED` | `11` | `11` | "prende la luz", "enciende led" | Pulso auxiliar |
| `DEMO_SOFTWARE` | `12` | `12` | "inicia demo", "secuencia demo" | Secuencia en catálogo |
| `giro 90 izq` | `13` | `17` | "gira noventa grados a la izquierda" | Pulso auxiliar |
| `giro 90 der` | `14` | `18` | "gira noventa grados a la derecha" | Pulso auxiliar |
| `vuelta 360` | `15` | `19` | "vuelta completa de 360" | Pulso auxiliar |

---

## 6. Pruebas, Seguridad y Compatibilidad Android/iOS

- **Pruebas unitarias JS:** `node practica-5-3-ia-iot/tests/voice-controller.test.js`
- **Pruebas unitarias Python:** `python -m unittest practica-5-3-ia-iot/tests/test_voice_service.py`
- **Verificación WSS externa (Postman):** conecta un WebSocket a `wss://3.214.170.24.nip.io/ws/vehiculos/1`, arma **Enviar a AWS**, graba una instrucción, pulsa **Confirmar y Ejecutar** y valida que llegue `movimiento_individual` con `id_comando`, `codigo` y marca de tiempo sin hardware conectado.
- **Compatibilidad Android / iOS:**
  - Requiere `https://` obligatorio (GitHub Pages o Vercel); `audio-manager.js` negocia automáticamente `audio/webm;codecs=opus` en Android/Desktop y `audio/mp4` en iOS Safari mediante `MediaRecorder.isTypeSupported()`.
  - Si el navegador carece de micrófono o el usuario niega permiso, permanece disponible la **entrada de texto de prueba** claramente identificada.
- **Checklist de seguridad y palabra clave `"Gemi"`:**
  - [x] Sin secretos ni claves IA en el frontend o repositorio; `.env` excluido por `.gitignore`.
  - [x] **Escucha continua local con palabra clave `"Gemi"` (`SpeechRecognition`):** permanece atenta consumiendo **0 tokens** en reposo y descarta frases cotidianas sin `"Gemi"`; incluye botón explícito **Activar / Desactivar micrófono** para cerrarlo por completo cuando no se utilice.
  - [x] **Razonamiento de direcciones contrarias:** frases como `"Gemi, ve a la dirección contraria de adelante"` (`RETROCEDER`), `"Gemi, haz lo opuesto de subir el brazo"` (`BAJAR_BRAZO`) o `"Gemi, está muy oscuro alumbra"` (`LED`) se traducen tanto por Gemini/Groq como por el simulador local.
  - [x] **Consumo estimado en Gemini (`gemini-2.5-flash`):** audio ~`32 tokens/segundo` (~64–160 tokens para un clip de 2–5 s) + ~350–450 tokens de instrucción del sistema + ~35 tokens JSON de respuesta (`~450–650 tokens` totales por consulta de audio; `0 tokens` en espera local).
  - [x] Validación estricta de tamaño (`<= 2 MB`), duración (`<= 8 s`), MIME permitido y rate limiting en backend.
  - [x] Rechazo automático de negaciones, órdenes múltiples, ambigüedad y códigos inventados.
  - [x] Toda salida remota/IA se inyecta con `textContent`.
  - [x] Confirmación humana obligatoria por comando; `DETENER` directo sin depender de la IA.
- **Integración multimodal en `CONTROL`:** Integrada también como pestaña **Voz IA (`#voz`)** compartiendo `ApiClient`, `WsClient` y autenticación RBAC/Invitado con selección exclusiva de vista (`Control`, `Gestos`, `Sensor`, `Voz IA`) y `DETENER` preventivo automático al cambiar de pestaña.

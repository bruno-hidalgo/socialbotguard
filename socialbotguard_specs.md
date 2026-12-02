# SocialBotGuard - Especificación Técnica del Proyecto (Multiplataforma)

## 1. Descripción General del Proyecto

**Nombre del Proyecto:** SocialBotGuard
**Objetivo:** Desarrollar un sistema de moderación y analítica en tiempo real que detecta cuentas falsas (bots) y spam en transmisiones en vivo. El sistema aplicará análisis heurístico (frecuencia, similitud y expresiones regulares) a los mensajes, clasificándolos con un nivel de riesgo (0-100%).

**Fuentes de Datos (Multiplataforma por URL):**
El sistema ingerirá mensajes de plataformas de streaming con chats públicos abiertos. El usuario solo debe pegar el enlace del stream y el sistema se encarga de la conexión automática. Las plataformas soportadas son:

1. **Twitch** (vía IRC público / WebSocket).
2. **Kick** (vía WebSocket público Pusher + extracción de ID de canal).
3. **YouTube Live** (vía librería `pytchat` mediante ID de video).
4. **Panel de Simulación Local** (fallback para inyección manual de pruebas de estrés en la feria).

## 2. Arquitectura y Stack Tecnológico

Proyecto estructurado como monorepo con separación de Frontend y Backend para despliegue gratuito.

* **Backend (API, WebSockets & Conectores):** Python 3.11+, FastAPI, Uvicorn.
  * *Librerías de conexión:* `pytchat` (YouTube), `websockets` o `twitchio` (Twitch), `websocket-client` + `curl_cffi` (Kick).
  * *Hosting:* Render (soporta WebSockets de larga duración).
* **Frontend (Dashboard Interactivo):** Next.js (App Router), React, Tailwind CSS. Gráficos dinámicos con Chart.js o Recharts.
  * *Hosting:* Vercel.
* **Base de Datos:** PostgreSQL.
  * *Hosting:* Supabase.

### 2.1. Estructura de Carpetas (Backend adaptado)

```text
socialbotguard/
├── backend/                  
│   ├── main.py               # FastAPI, WebSockets al Frontend
│   ├── platform_router.py    # Recibe la URL, detecta plataforma (Twitch/Kick/YT) y lanza el listener
│   ├── listeners/            # Conectores específicos por plataforma
│   │   ├── twitch_listener.py
│   │   ├── kick_listener.py
│   │   └── youtube_listener.py
│   ├── heuristica.py         # Motor de reglas matemáticas (similitud, frecuencia)
│   ├── database.py           # Conexión a PostgreSQL (Supabase)
│   ├── requirements.txt      
```

## 3. Modelo de Datos (PostgreSQL en Supabase)

Para optimizar el almacenamiento al procesar miles de mensajes en vivo, se recomienda guardar el historial completo en RAM (caché) y persistir solo los metadatos y las alertas.

1. **`usuarios`**: `id`, `username`, `plataforma` (String: 'kick'|'twitch'|'youtube'|'local'), `riesgo_acumulado`, `estado`.
2. **`alertas`**: `id`, `usuario_id`, `plataforma`, `nivel_riesgo`, `motivo`, `fecha_alerta`, `texto_evidencia`.

## 4. Lógica de Negocio: Motor Heurístico

El módulo `heuristica.py` evalúa los mensajes estandarizados que llegan desde cualquier listener. Formato estándar: `{ "username": str, "texto": str, "timestamp": float, "plataforma": str }`.
Un mensaje es "BOT" si `Riesgo Total` $\ge$ `50%`.
*Normalización previa:* Minúsculas, limpieza de leetspeak (ej. `0 -> o`) y colapso de caracteres repetidos.

* **Regla 1: Frecuencia -> +40%**
  * $\ge 3$ mensajes del mismo usuario en un intervalo $< 5.0$ segundos.
* **Regla 2: Similitud Léxica -> +50%**
  * `difflib.SequenceMatcher` $> 0.80$ respecto a los últimos 5 mensajes del usuario.
* **Regla 3: Patrones Sospechosos -> +20%**
  * Contiene enlaces (`http://`, `https://`, `www.`) O está en MAYÚSCULAS sostenidas ($\ge 6$ caracteres).

## 5. Especificaciones del Backend (Platform Router)

* **`POST /api/stream/connect`**: Recibe un payload `{ "url": "https://twitch.tv/auronplay" }`.
  1. El `platform_router.py` analiza la URL (Regex).
  2. Extrae el identificador (ej. `auronplay`).
  3. Lanza como tarea asíncrona (`asyncio.create_task`) el listener correspondiente (ej. `twitch_listener.py`).
* **`POST /api/stream/disconnect`**: Detiene la tarea de escucha actual.
* **`WS /ws`**: Emite el resultado JSON de la heurística al Frontend para su renderizado interactivo.

## 6. Especificaciones del Frontend (Next.js)

Interfaz a pantalla completa (CSS Grid) dividida en 3 columnas:

1. **Panel de Ingestión (Izquierda)**
   * Input principal: "Pega el enlace del Live (Twitch, Kick, YouTube)".
   * Botón "Analizar Stream".
   * Indicador visual de estado y plataforma conectada.
   * Acordeón secundario: "Modo Simulador" (para inyectar spam manualmente sin depender de internet).
2. **Muro de Moderación (Centro)**
   * Tarjetas verdes (Tráfico seguro) y rojas con animación intermitente (Bots/Spam).
   * Muestra el porcentaje de riesgo, plataforma de origen y botones de acción (Silenciar / Falso Positivo).
3. **Métricas en Vivo (Derecha)**
   * Contadores: Total procesados, Tráfico Seguro, Spam bloqueado.
   * Gráfico visual de proporción (Spam vs. Seguro) que reacciona en tiempo real a la avalancha de mensajes.
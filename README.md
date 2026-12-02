# SocialBotGuard

Sistema de moderación y analítica en tiempo real que detecta bots y spam en chats de transmisiones en vivo (**Twitch**, **Kick**, **YouTube Live** y **Simulador Local**) mediante análisis heurístico.

> Configurado para **ejecución local inmediata** (incluye SQLite local por defecto, sin necesidad de cuentas cloud ni base de datos externa para probarlo).

---

## Arquitectura del Monorepo

```text
socialbotguard/
├── backend/                  # FastAPI + WebSockets + conectores Twitch/Kick/YouTube + motor heurístico
│   ├── listeners/            # Conectores por plataforma
│   ├── main.py               # API REST y WebSocket /ws
│   ├── platform_router.py    # Detector de URLs y gestor asíncrono de streams
│   ├── heuristica.py         # Motor de reglas matemáticas (frecuencia, similitud, patrones)
│   ├── database.py           # Persistencia SQLite local (o PostgreSQL/Supabase opcional)
│   └── tests/                # Pruebas automatizadas con pytest
├── frontend/                 # Dashboard Next.js (App Router + Tailwind CSS + Recharts)
├── start.sh                  # Arranque local automático (Linux / macOS)
├── start.bat                 # Arranque local automático (Windows)
└── socialbotguard_specs.md   # Especificación técnica del proyecto
```

---

## Requisitos previos

- **Python 3.11+**
- **Node.js 18+** y **npm**

---

## Ejecución rápida en local

### Opción A: Script automático

**Linux / macOS:**
```bash
chmod +x start.sh
./start.sh
```

**Windows (CMD / PowerShell):**
```bat
start.bat
```

Al iniciar, abre en tu navegador:
- **Dashboard Frontend:** http://localhost:3100
- **API Backend (Swagger):** http://localhost:8000/docs

---

### Opción B: Manual (dos terminales)

#### 1. Backend (puerto `8000`)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate      # En Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

#### 2. Frontend (puerto `3100`)
```bash
cd frontend
npm install
npm run dev
```

---

## Pruebas automatizadas (Backend)

```bash
cd backend
source .venv/bin/activate
pytest -v
```

---

## Uso opcional con PostgreSQL / Supabase

Por defecto el backend crea y usa `backend/socialbotguard.db` (SQLite).  
Si deseas conectar a Supabase / PostgreSQL:

1. Copia `backend/.env.example` a `backend/.env`.
2. Configura `DATABASE_URL=postgresql://usuario:password@host:5432/postgres`.
3. Instala el driver: `pip install "psycopg[binary]"`.

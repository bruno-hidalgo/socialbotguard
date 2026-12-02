"""Punto de entrada del backend FastAPI + WebSockets para SocialBotGuard."""

from __future__ import annotations

import os
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from database import DatabaseManager
from heuristica import MotorHeuristico
from platform_router import PlatformRouter

load_dotenv(Path(__file__).resolve().parent / ".env")


class ConnectRequest(BaseModel):
    url: str = Field(..., min_length=3, description="URL pública del stream (Twitch, Kick o YouTube)")


class SimulateMessageRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    texto: str = Field(..., min_length=1, max_length=1000)
    plataforma: Literal["local", "twitch", "kick", "youtube"] = "local"
    repeticiones: int = Field(default=1, ge=1, le=20)
    intervalo_ms: int = Field(default=100, ge=0, le=2000)


class ModerationActionRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    plataforma: str = Field(default="local", min_length=1, max_length=32)
    action: Literal["mute", "false_positive", "reset"]


class ModerationTarget(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    plataforma: str = Field(default="local", min_length=1, max_length=32)


class BatchModerationRequest(BaseModel):
    targets: list[ModerationTarget] = Field(..., min_length=1, max_length=100)
    action: Literal["mute", "false_positive", "reset"]


class ConnectionManager:
    """Administra clientes WebSocket conectados del frontend."""

    def __init__(self) -> None:
        self.active: list[WebSocket] = []

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active:
            self.active.remove(websocket)

    async def broadcast(self, payload: dict[str, Any]) -> None:
        disconnected: list[WebSocket] = []
        for ws in list(self.active):
            try:
                await ws.send_json(payload)
            except Exception:
                disconnected.append(ws)
        for ws in disconnected:
            self.disconnect(ws)


class AppState:
    """Estado compartido de la aplicación en RAM."""

    def __init__(self, database_url: str | None = None) -> None:
        self.db = DatabaseManager(database_url=database_url)
        self.motor = MotorHeuristico()
        self.ws_manager = ConnectionManager()
        self.recent_messages: deque[dict[str, Any]] = deque(maxlen=500)
        self.total_procesados = 0
        self.trafico_seguro = 0
        self.spam_bloqueado = 0
        self._msg_seq = 0

        async def _on_message(msg: dict[str, Any]) -> None:
            await self.procesar_mensaje(msg)

        async def _on_status(status: dict[str, Any]) -> None:
            await self.ws_manager.broadcast({"type": "stream_status", "data": status})

        self.router = PlatformRouter(on_message=_on_message, on_status_change=_on_status)

    def get_metrics(self) -> dict[str, Any]:
        return {
            "total_procesados": self.total_procesados,
            "trafico_seguro": self.trafico_seguro,
            "spam_bloqueado": self.spam_bloqueado,
        }

    def reset_metrics(self) -> dict[str, Any]:
        self.total_procesados = 0
        self.trafico_seguro = 0
        self.spam_bloqueado = 0
        self.recent_messages.clear()
        self.motor.reset()
        return self.get_metrics()

    async def procesar_mensaje(self, mensaje: dict[str, Any]) -> dict[str, Any]:
        evaluado = self.motor.evaluar(mensaje)
        db_info = self.db.registrar_mensaje_evaluado(
            username=evaluado["username"],
            plataforma=evaluado["plataforma"],
            riesgo=evaluado["riesgo"],
            es_bot=evaluado["es_bot"],
            motivos=evaluado["motivos"],
            texto=evaluado["texto"],
        )
        # Sincronizar estado persistido en caso de que el usuario ya estuviera moderado
        estado_db = db_info["estado_usuario"]
        if estado_db != evaluado["estado_usuario"]:
            self.motor.set_user_state(evaluado["plataforma"], evaluado["username"], estado_db)
            evaluado["estado_usuario"] = estado_db
            if estado_db == "falso_positivo":
                evaluado["es_bot"] = False
                evaluado["riesgo"] = min(evaluado["riesgo"], 49)
            elif estado_db == "silenciado":
                evaluado["es_bot"] = True
                evaluado["riesgo"] = 100

        self._msg_seq += 1
        self.total_procesados += 1
        if evaluado["es_bot"]:
            self.spam_bloqueado += 1
        else:
            self.trafico_seguro += 1

        evento = {
            "id": f"msg-{self._msg_seq}-{int(evaluado['timestamp'] * 1000)}",
            "alerta_id": db_info["alerta_id"],
            **evaluado,
        }
        self.recent_messages.appendleft(evento)

        await self.ws_manager.broadcast(
            {
                "type": "chat_message",
                "data": evento,
                "metrics": self.get_metrics(),
            }
        )
        return evento

    async def aplicar_moderacion(
        self,
        targets: list[tuple[str, str]],
        action: Literal["mute", "false_positive", "reset"],
    ) -> list[dict[str, Any]]:
        """Aplica una acción de moderación en BD, motor heurístico y caché RAM."""
        estado_map = {
            "mute": "silenciado",
            "false_positive": "falso_positivo",
            "reset": "activo",
        }
        nuevo_estado = estado_map[action]
        unique_targets: dict[tuple[str, str], str] = {}
        for username, plataforma in targets:
            key = (username.lower(), plataforma.lower())
            unique_targets.setdefault(key, username)

        updated_rows: list[dict[str, Any]] = []
        for ( _user_low, plat_low), original_name in unique_targets.items():
            row = self.db.actualizar_estado_usuario(original_name, plat_low, nuevo_estado)
            self.motor.set_user_state(plat_low, original_name, nuevo_estado)
            updated_rows.append(row)

        for item in self.recent_messages:
            key = (item["username"].lower(), item["plataforma"].lower())
            if key in unique_targets:
                estaba_bot = item["es_bot"]
                item["estado_usuario"] = nuevo_estado
                if nuevo_estado == "falso_positivo":
                    item["es_bot"] = False
                    if estaba_bot:
                        self.spam_bloqueado = max(0, self.spam_bloqueado - 1)
                        self.trafico_seguro += 1
                elif nuevo_estado == "silenciado":
                    item["es_bot"] = True
                    item["riesgo"] = 100
                    if not estaba_bot:
                        self.trafico_seguro = max(0, self.trafico_seguro - 1)
                        self.spam_bloqueado += 1

        for row in updated_rows:
            await self.ws_manager.broadcast(
                {
                    "type": "moderation_update",
                    "data": row,
                    "metrics": self.get_metrics(),
                }
            )
        return updated_rows


def create_app(database_url: str | None = None) -> FastAPI:
    state = AppState(database_url=database_url)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        state.db.init_db()
        yield
        await state.router.disconnect(emit=False)

    app = FastAPI(
        title="SocialBotGuard API",
        version="1.0.0",
        description="Moderación y analítica heurística en tiempo real para chats en vivo",
        lifespan=lifespan,
    )
    app.state.core = state

    cors_raw = os.getenv("CORS_ORIGINS", "http://localhost:3100,http://127.0.0.1:3100")
    origins = [o.strip() for o in cors_raw.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "database": state.db.backend_name,
            "stream": state.router.get_status(),
            "metrics": state.get_metrics(),
        }

    @app.get("/api/stream/status")
    async def stream_status() -> dict[str, Any]:
        return state.router.get_status()

    @app.post("/api/stream/connect")
    async def stream_connect(req: ConnectRequest) -> dict[str, Any]:
        try:
            status = await state.router.connect(req.url)
            return status
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/stream/disconnect")
    async def stream_disconnect() -> dict[str, Any]:
        return await state.router.disconnect(emit=True)

    @app.post("/api/simulate")
    async def simulate_messages(req: SimulateMessageRequest) -> dict[str, Any]:
        import asyncio

        resultados: list[dict[str, Any]] = []
        for idx in range(req.repeticiones):
            evento = await state.procesar_mensaje(
                {
                    "username": req.username,
                    "texto": req.texto,
                    "timestamp": time.time(),
                    "plataforma": req.plataforma,
                }
            )
            resultados.append(evento)
            if idx < req.repeticiones - 1 and req.intervalo_ms > 0:
                await asyncio.sleep(req.intervalo_ms / 1000.0)

        return {
            "procesados": len(resultados),
            "eventos": resultados,
            "metrics": state.get_metrics(),
        }

    @app.post("/api/moderation/action")
    async def moderation_action(req: ModerationActionRequest) -> dict[str, Any]:
        rows = await state.aplicar_moderacion([(req.username, req.plataforma)], req.action)
        return {"usuario": rows[0], "metrics": state.get_metrics()}

    @app.post("/api/moderation/batch")
    async def moderation_batch(req: BatchModerationRequest) -> dict[str, Any]:
        rows = await state.aplicar_moderacion(
            [(t.username, t.plataforma) for t in req.targets],
            req.action,
        )
        return {"actualizados": len(rows), "metrics": state.get_metrics()}

    @app.get("/api/alerts")
    async def get_alerts(limit: int = 50) -> dict[str, Any]:
        return {"alerts": state.db.listar_alertas(limite=max(1, min(limit, 200)))}

    @app.post("/api/metrics/reset")
    async def reset_metrics() -> dict[str, Any]:
        metrics = state.reset_metrics()
        await state.ws_manager.broadcast(
            {
                "type": "snapshot",
                "data": {
                    "stream": state.router.get_status(),
                    "metrics": metrics,
                    "recent_messages": [],
                },
            }
        )
        return {"metrics": metrics}

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        await state.ws_manager.connect(websocket)
        try:
            await websocket.send_json(
                {
                    "type": "snapshot",
                    "data": {
                        "stream": state.router.get_status(),
                        "metrics": state.get_metrics(),
                        "recent_messages": list(state.recent_messages),
                    },
                }
            )
            while True:
                # Mantener la conexión viva y escuchar pings del cliente si envía alguno
                await websocket.receive_text()
        except WebSocketDisconnect:
            state.ws_manager.disconnect(websocket)
        except Exception:
            state.ws_manager.disconnect(websocket)

    return app


app = create_app()

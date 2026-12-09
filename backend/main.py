"""Punto de entrada del backend FastAPI + WebSockets para SocialBotGuard."""

from __future__ import annotations

import asyncio
import csv
import difflib
import io
import os
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Response, WebSocket, WebSocketDisconnect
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


class RuleCreateRequest(BaseModel):
    tipo: Literal["blacklist", "whitelist"]
    patron: str = Field(..., min_length=2, max_length=120)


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
        self._top_users_cache: list[dict[str, Any]] = []

        async def _on_message(msg: dict[str, Any]) -> None:
            await self.procesar_mensaje(msg)

        async def _on_status(status: dict[str, Any]) -> None:
            await self.ws_manager.broadcast({"type": "stream_status", "data": status})

        self.router = PlatformRouter(on_message=_on_message, on_status_change=_on_status)

    def sync_rules_to_motor(self) -> list[dict[str, Any]]:
        rules = self.db.listar_reglas()
        blacklist = [r["patron"] for r in rules if r["tipo"] == "blacklist"]
        whitelist = [r["patron"] for r in rules if r["tipo"] == "whitelist"]
        self.motor.set_rules(blacklist, whitelist)
        return rules

    def refresh_top_users(self) -> list[dict[str, Any]]:
        self._top_users_cache = self.db.listar_usuarios(
            solo_reincidentes=True,
            limite=5,
        )
        return self._top_users_cache

    def compute_chat_health(self) -> dict[str, Any]:
        ahora = time.time()
        ventana = [m for m in self.recent_messages if (ahora - m["timestamp"]) <= 60.0]
        if not ventana:
            ventana = list(self.recent_messages)[:30]

        if not ventana:
            return {
                "estado": "Normal",
                "tasa_bots": 0,
                "raid_activo": False,
                "recomendacion": "Sin tráfico reciente. Esperando mensajes.",
            }

        bots_ventana = [m for m in ventana if m["es_bot"]]
        tasa = round((len(bots_ventana) / len(ventana)) * 100)
        raid_activo = any(bool(m.get("es_raid")) for m in bots_ventana)

        if raid_activo or tasa >= 40:
            estado = "Bajo Ataque"
            recomendacion = (
                "Ataque activo o raid detectado. Activa modo lento o solo seguidores y bloquea los patrones repetidos."
            )
        elif tasa >= 15:
            estado = "Sospechoso"
            recomendacion = (
                "Aumento de spam reciente. Revisa la pestaña Repetidos y silencia cuentas reincidentes."
            )
        else:
            estado = "Normal"
            recomendacion = "Tráfico estable. No se requieren restricciones adicionales."

        return {
            "estado": estado,
            "tasa_bots": tasa,
            "raid_activo": raid_activo,
            "recomendacion": recomendacion,
        }

    def get_metrics(self) -> dict[str, Any]:
        return {
            "total_procesados": self.total_procesados,
            "trafico_seguro": self.trafico_seguro,
            "spam_bloqueado": self.spam_bloqueado,
            "salud": self.compute_chat_health(),
            "top_reincidentes": self._top_users_cache,
        }

    def reset_metrics(self) -> dict[str, Any]:
        self.total_procesados = 0
        self.trafico_seguro = 0
        self.spam_bloqueado = 0
        self.recent_messages.clear()
        self.motor.reset()
        self.refresh_top_users()
        return self.get_metrics()

    def _reclasificar_previos(self, evento: dict[str, Any]) -> list[dict[str, Any]]:
        """Reclasifica retroactivamente mensajes recientes que entraron como seguros antes de confirmarse el spam/raid."""
        if not evento["es_bot"] or evento.get("estado_usuario") == "falso_positivo":
            return []

        now_ts = float(evento["timestamp"])
        user_low = evento["username"].lower()
        plat_low = evento["plataforma"].lower()
        norm = str(evento.get("texto_normalizado") or "")
        es_raid = bool(evento.get("es_raid", False))
        es_frecuencia = any("Frecuencia alta" in m for m in evento.get("motivos", []))

        reclassified: list[dict[str, Any]] = []
        motivo_retro = "Reclasificado (patrón confirmado)"

        for item in self.recent_messages:
            age = now_ts - float(item["timestamp"])
            if age > 30.0:
                break
            if item["es_bot"] or item.get("estado_usuario") == "falso_positivo":
                continue

            item_norm = str(item.get("texto_normalizado") or "")
            mismo_usuario = (
                item["username"].lower() == user_low
                and item["plataforma"].lower() == plat_low
            )

            coincide = False
            if mismo_usuario:
                if es_frecuencia and age <= (self.motor.ventana_segundos + 1.0):
                    coincide = True
                elif norm and item_norm:
                    if difflib.SequenceMatcher(None, norm, item_norm).ratio() > self.motor.umbral_similitud:
                        coincide = True
            elif es_raid and age <= (self.motor.ventana_raid_segundos + 1.0):
                if norm and item_norm == norm:
                    coincide = True

            if not coincide:
                continue

            item["es_bot"] = True
            item["es_raid"] = bool(item.get("es_raid", False)) or es_raid
            item["riesgo"] = max(int(item["riesgo"]), int(evento["riesgo"]))
            if motivo_retro not in item["motivos"]:
                item["motivos"] = [*item["motivos"], motivo_retro]

            self.trafico_seguro = max(0, self.trafico_seguro - 1)
            self.spam_bloqueado += 1

            db_retro = self.db.registrar_mensaje_evaluado(
                username=item["username"],
                plataforma=item["plataforma"],
                riesgo=item["riesgo"],
                es_bot=True,
                motivos=item["motivos"],
                texto=item["texto"],
            )
            item["alerta_id"] = db_retro["alerta_id"]
            reclassified.append(dict(item))

        if reclassified:
            self.refresh_top_users()

        return reclassified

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
            self.refresh_top_users()
        else:
            self.trafico_seguro += 1

        evento = {
            "id": f"msg-{self._msg_seq}-{int(evaluado['timestamp'] * 1000)}",
            "alerta_id": db_info["alerta_id"],
            **evaluado,
        }
        reclassified = self._reclasificar_previos(evento)
        self.recent_messages.appendleft(evento)

        await self.ws_manager.broadcast(
            {
                "type": "chat_message",
                "data": evento,
                "reclassified": reclassified,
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
        for (_user_low, plat_low), original_name in unique_targets.items():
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

        self.refresh_top_users()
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
        state.sync_rules_to_motor()
        state.refresh_top_users()
        yield
        await state.router.disconnect(emit=False)

    app = FastAPI(
        title="SocialBotGuard API",
        version="1.1.0",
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
            return await state.router.connect(req.url)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/stream/disconnect")
    async def stream_disconnect() -> dict[str, Any]:
        return await state.router.disconnect(emit=True)

    @app.post("/api/simulate")
    async def simulate_messages(req: SimulateMessageRequest) -> dict[str, Any]:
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
        return {"alerts": state.db.listar_alertas(limite=max(1, min(limit, 500)))}

    @app.get("/api/users")
    async def get_users(
        estado: str | None = None,
        solo_reincidentes: bool = False,
        limit: int = 50,
    ) -> dict[str, Any]:
        return {
            "users": state.db.listar_usuarios(
                estado=estado,
                solo_reincidentes=solo_reincidentes,
                limite=max(1, min(limit, 200)),
            )
        }

    @app.get("/api/rules")
    async def get_rules() -> dict[str, Any]:
        return {"rules": state.db.listar_reglas()}

    @app.post("/api/rules")
    async def create_rule(req: RuleCreateRequest) -> dict[str, Any]:
        rule = state.db.crear_regla(req.tipo, req.patron)
        rules = state.sync_rules_to_motor()
        await state.ws_manager.broadcast({"type": "rules_update", "data": rules})
        return {"rule": rule, "rules": rules}

    @app.delete("/api/rules/{rule_id}")
    async def delete_rule(rule_id: int) -> dict[str, Any]:
        deleted = state.db.eliminar_regla(rule_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Regla no encontrada.")
        rules = state.sync_rules_to_motor()
        await state.ws_manager.broadcast({"type": "rules_update", "data": rules})
        return {"deleted": True, "rules": rules}

    @app.get("/api/export/alerts")
    async def export_alerts(format: Literal["csv", "json"] = "csv") -> Response:
        alerts = state.db.listar_alertas(limite=500)
        if format == "json":
            import json

            content = json.dumps({"alerts": alerts}, ensure_ascii=False, indent=2)
            return Response(
                content=content,
                media_type="application/json",
                headers={
                    "Content-Disposition": 'attachment; filename="socialbotguard_alertas.json"'
                },
            )

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(
            [
                "id",
                "fecha_alerta",
                "plataforma",
                "username",
                "estado_usuario",
                "nivel_riesgo",
                "motivo",
                "texto_evidencia",
            ]
        )
        for a in alerts:
            writer.writerow(
                [
                    a["id"],
                    a["fecha_alerta"],
                    a["plataforma"],
                    a["username"],
                    a["estado_usuario"],
                    a["nivel_riesgo"],
                    a["motivo"],
                    a["texto_evidencia"],
                ]
            )
        return Response(
            content=output.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="socialbotguard_alertas.csv"'
            },
        )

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
                        "rules": state.db.listar_reglas(),
                    },
                }
            )
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            state.ws_manager.disconnect(websocket)
        except Exception:
            state.ws_manager.disconnect(websocket)

    return app


app = create_app()

"""Enrutador multiplataforma: analiza la URL y gestiona la tarea de escucha activa."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import parse_qs, urlparse

from listeners import listen_kick, listen_twitch, listen_youtube

TWITCH_RE = re.compile(r"^(?:www\.)?twitch\.tv/([a-zA-Z0-9_]{2,32})/?$", re.IGNORECASE)
KICK_RE = re.compile(r"^(?:www\.)?kick\.com/([a-zA-Z0-9_-]{2,40})/?$", re.IGNORECASE)
YT_LIVE_PATH_RE = re.compile(r"^/(?:live|shorts|embed)/([a-zA-Z0-9_-]{11})/?$")
YT_VIDEO_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{11}$")

MessageCallback = Callable[[dict[str, Any]], Awaitable[None]]
StatusCallback = Callable[[dict[str, Any]], Awaitable[None]]


def parse_stream_url(url: str) -> tuple[str, str]:
    """Detecta plataforma ('twitch' | 'kick' | 'youtube') y extrae el identificador."""
    raw = url.strip()
    if not raw:
        raise ValueError("La URL del stream no puede estar vacía.")

    if "://" not in raw:
        raw = f"https://{raw}"

    parsed = urlparse(raw)
    host = (parsed.netloc or "").lower()
    path = parsed.path or "/"

    if "twitch.tv" in host:
        match = TWITCH_RE.match(f"{host}{path}")
        if match:
            return "twitch", match.group(1).lower()
        raise ValueError("No se pudo extraer el canal de Twitch de la URL.")

    if "kick.com" in host:
        match = KICK_RE.match(f"{host}{path}")
        if match:
            return "kick", match.group(1).lower()
        raise ValueError("No se pudo extraer el canal de Kick de la URL.")

    if "youtu.be" in host:
        vid = path.strip("/").split("/")[0]
        if YT_VIDEO_ID_RE.match(vid):
            return "youtube", vid
        raise ValueError("No se pudo extraer el ID de video de youtu.be.")

    if "youtube.com" in host or "youtube-nocookie.com" in host:
        qs = parse_qs(parsed.query)
        if "v" in qs and YT_VIDEO_ID_RE.match(qs["v"][0]):
            return "youtube", qs["v"][0]
        match = YT_LIVE_PATH_RE.match(path)
        if match:
            return "youtube", match.group(1)
        raise ValueError(
            "URL de YouTube no válida. Usa un enlace con ?v=ID o /live/ID."
        )

    raise ValueError(
        "Plataforma no soportada. Ingresa una URL de Twitch, Kick o YouTube Live."
    )


@dataclass
class StreamState:
    connected: bool = False
    status: str = "disconnected"  # disconnected | connecting | connected | error
    plataforma: str | None = None
    identificador: str | None = None
    url: str | None = None
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "connected": self.connected,
            "status": self.status,
            "plataforma": self.plataforma,
            "identificador": self.identificador,
            "url": self.url,
            "error": self.error,
        }


class PlatformRouter:
    """Administra la conexión activa del stream y lanza el listener en asyncio."""

    def __init__(
        self,
        on_message: MessageCallback,
        on_status_change: StatusCallback | None = None,
    ) -> None:
        self._on_message = on_message
        self._on_status_change = on_status_change
        self._task: asyncio.Task[None] | None = None
        self.state = StreamState()

    def get_status(self) -> dict[str, Any]:
        return self.state.to_dict()

    async def _emit_status(self) -> None:
        if self._on_status_change:
            await self._on_status_change(self.state.to_dict())

    async def connect(self, url: str) -> dict[str, Any]:
        plataforma, identificador = parse_stream_url(url)
        await self.disconnect(emit=False)

        self.state = StreamState(
            connected=False,
            status="connecting",
            plataforma=plataforma,
            identificador=identificador,
            url=url.strip(),
            error=None,
        )
        await self._emit_status()

        async def _listener_status(status: str, error: str | None) -> None:
            if status == "connected":
                self.state.connected = True
                self.state.status = "connected"
                self.state.error = None
            elif status == "error":
                self.state.connected = False
                self.state.status = "error"
                self.state.error = error
            await self._emit_status()

        async def _runner() -> None:
            try:
                if plataforma == "twitch":
                    await listen_twitch(identificador, self._on_message, _listener_status)
                elif plataforma == "kick":
                    await listen_kick(identificador, self._on_message, _listener_status)
                elif plataforma == "youtube":
                    await listen_youtube(identificador, self._on_message, _listener_status)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.state.connected = False
                self.state.status = "error"
                self.state.error = str(exc)
                await self._emit_status()

        self._task = asyncio.create_task(_runner())
        return self.state.to_dict()

    async def disconnect(self, emit: bool = True) -> dict[str, Any]:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass
        self._task = None

        self.state = StreamState()
        if emit:
            await self._emit_status()
        return self.state.to_dict()

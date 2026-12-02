"""Listener de chat público de Kick vía curl_cffi + Pusher WebSocket."""

from __future__ import annotations

import asyncio
import json
import re
import threading
import time
from collections.abc import Awaitable, Callable
from typing import Any

import websocket
from curl_cffi import requests as curl_requests

PUSHER_WS_URL = (
    "wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679"
    "?protocol=7&client=js&version=8.4.0-rc2&flash=false"
)
EMOTE_TAG_RE = re.compile(r"\[emote:\d+:([^\]]+)\]")

MessageCallback = Callable[[dict[str, Any]], Awaitable[None]]
StatusCallback = Callable[[str, str | None], Awaitable[None]]


def _obtener_chatroom_id(channel_slug: str) -> int:
    slug = channel_slug.strip().lower()
    urls = [
        f"https://kick.com/api/v2/channels/{slug}",
        f"https://kick.com/api/v1/channels/{slug}",
    ]
    last_err: Exception | None = None
    for url in urls:
        try:
            resp = curl_requests.get(url, impersonate="chrome", timeout=12)
            if resp.status_code == 200:
                data = resp.json()
                chatroom = data.get("chatroom") or {}
                if "id" in chatroom:
                    return int(chatroom["id"])
        except Exception as exc:
            last_err = exc
    raise RuntimeError(
        f"No se pudo obtener el chatroom_id de Kick para '{slug}'. "
        + (f"Detalle: {last_err}" if last_err else "")
    )


def _limpiar_texto_kick(content: str) -> str:
    return EMOTE_TAG_RE.sub(r":\1:", content).strip()


async def listen_kick(
    channel_slug: str,
    on_message: MessageCallback,
    on_status: StatusCallback | None = None,
) -> None:
    """Obtiene el chatroom ID de Kick y escucha el stream en tiempo real vía Pusher."""
    chatroom_id = await asyncio.to_thread(_obtener_chatroom_id, channel_slug)
    loop = asyncio.get_running_loop()
    stop_event = threading.Event()
    error_holder: list[str] = []

    def _run_ws() -> None:
        ws_app: websocket.WebSocketApp | None = None

        def on_open(ws: websocket.WebSocketApp) -> None:
            subscribe_msg = {
                "event": "pusher:subscribe",
                "data": {"auth": "", "channel": f"chatrooms.{chatroom_id}.v2"},
            }
            ws.send(json.dumps(subscribe_msg))
            if on_status:
                asyncio.run_coroutine_threadsafe(on_status("connected", None), loop)

        def on_ws_message(ws: websocket.WebSocketApp, raw_message: str) -> None:
            if stop_event.is_set():
                ws.close()
                return
            try:
                payload = json.loads(raw_message)
                event_name = payload.get("event", "")
                if event_name == "pusher:ping":
                    ws.send(json.dumps({"event": "pusher:pong", "data": {}}))
                    return
                if "ChatMessageEvent" not in event_name:
                    return

                inner_raw = payload.get("data", "{}")
                inner = json.loads(inner_raw) if isinstance(inner_raw, str) else inner_raw
                sender = inner.get("sender") or {}
                username = str(sender.get("username") or "anonimo")
                texto = _limpiar_texto_kick(str(inner.get("content") or ""))
                if not texto:
                    return

                asyncio.run_coroutine_threadsafe(
                    on_message(
                        {
                            "username": username,
                            "texto": texto,
                            "timestamp": time.time(),
                            "plataforma": "kick",
                        }
                    ),
                    loop,
                )
            except Exception:
                # Ignora tramas malformadas individuales sin botar la conexión
                return

        def on_error(_ws: websocket.WebSocketApp, err: Any) -> None:
            if not stop_event.is_set():
                error_holder.append(str(err))

        ws_app = websocket.WebSocketApp(
            PUSHER_WS_URL,
            on_open=on_open,
            on_message=on_ws_message,
            on_error=on_error,
        )

        def _watcher() -> None:
            stop_event.wait()
            try:
                ws_app.close()
            except Exception:
                pass

        watcher_thread = threading.Thread(target=_watcher, daemon=True)
        watcher_thread.start()
        ws_app.run_forever(ping_interval=25, ping_timeout=10)

    try:
        await asyncio.to_thread(_run_ws)
        if error_holder and not stop_event.is_set():
            msg = f"Error en Kick ({channel_slug}): {error_holder[-1]}"
            if on_status:
                await on_status("error", msg)
            raise RuntimeError(msg)
    except asyncio.CancelledError:
        stop_event.set()
        raise
    except Exception as exc:
        stop_event.set()
        if on_status:
            await on_status("error", f"Error en Kick ({channel_slug}): {exc}")
        raise
    finally:
        stop_event.set()

"""Listener de chat público de Kick vía curl_cffi + negociación realtime (Centrifugo / Pusher)."""

from __future__ import annotations

import asyncio
import json
import re
import threading
import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import websocket
from curl_cffi import requests as curl_requests

EMOTE_TAG_RE = re.compile(r"\[emote:\d+:([^\]]+)\]")

MessageCallback = Callable[[dict[str, Any]], Awaitable[None]]
StatusCallback = Callable[[str, str | None], Awaitable[None]]


def _obtener_datos_canal(channel_slug: str) -> tuple[int, int]:
    """Obtiene (channel_id, chatroom_id) desde la API pública de Kick."""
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
                if "id" in data and "id" in chatroom:
                    return int(data["id"]), int(chatroom["id"])
        except Exception as exc:
            last_err = exc
    raise RuntimeError(
        f"No se pudo obtener la información del canal de Kick '{slug}'. "
        + (f"Detalle: {last_err}" if last_err else "")
    )


def _negociar_conexion_realtime(channel_id: int) -> dict[str, Any]:
    """Negocia el proveedor WebSocket activo con Kick (Centrifugo o Pusher)."""
    client_id = str(uuid.uuid4())
    conn_resp = curl_requests.post(
        f"https://web.kick.com/api/v1/realtime/channels/{channel_id}/chat/connection",
        json={
            "client": {"id": client_id, "type": "web"},
            "capabilities": {
                "accepted_providers": [
                    {"provider": "centrifugo"},
                    {"provider": "pusher"},
                ]
            },
        },
        impersonate="chrome",
        timeout=12,
    )
    if conn_resp.status_code != 200:
        raise RuntimeError(
            f"Kick rechazó la negociación realtime (HTTP {conn_resp.status_code})."
        )

    connections = ((conn_resp.json().get("data") or {}).get("connections")) or []
    if not connections:
        raise RuntimeError("Kick no devolvió conexiones WebSocket disponibles.")

    selected = connections[0]
    provider = str(selected.get("provider") or "").lower()
    creds = selected.get("credentials") or {}

    if provider == "centrifugo":
        ws_url = creds.get("url")
        if not ws_url:
            raise RuntimeError("Kick no incluyó URL de Centrifugo.")
        auth_resp = curl_requests.post(
            "https://web.kick.com/api/v1/realtime/auth/connection",
            json={"client_id": client_id},
            impersonate="chrome",
            timeout=12,
        )
        if auth_resp.status_code != 200:
            raise RuntimeError(
                f"Error obteniendo token Centrifugo (HTTP {auth_resp.status_code})."
            )
        token = ((auth_resp.json().get("data") or {}).get("token")) or ""
        if not token:
            raise RuntimeError("Kick devolvió un token Centrifugo vacío.")
        return {"provider": "centrifugo", "url": ws_url, "token": token}

    if provider == "pusher":
        app_key = creds.get("app_key") or creds.get("appKey")
        cluster = creds.get("cluster") or "us2"
        if not app_key:
            raise RuntimeError("Kick no incluyó appKey de Pusher.")
        ws_url = (
            f"wss://ws-{cluster}.pusher.com/app/{app_key}"
            "?protocol=7&client=js&version=8.4.0-rc2&flash=false"
        )
        return {"provider": "pusher", "url": ws_url}

    raise RuntimeError(f"Proveedor realtime de Kick no soportado: {provider}")


def _limpiar_texto_kick(content: str) -> str:
    return EMOTE_TAG_RE.sub(r":\1:", content).strip()


def _extraer_chat_event(event_name: str, inner_raw: Any) -> dict[str, Any] | None:
    """Convierte un evento ChatMessageEvent de Kick al formato estándar."""
    if "ChatMessageEvent" not in event_name:
        return None
    inner = json.loads(inner_raw) if isinstance(inner_raw, str) else inner_raw
    if not isinstance(inner, dict):
        return None
    sender = inner.get("sender") or {}
    username = str(sender.get("username") or "anonimo")
    texto = _limpiar_texto_kick(str(inner.get("content") or ""))
    if not texto:
        return None
    return {
        "username": username,
        "texto": texto,
        "timestamp": time.time(),
        "plataforma": "kick",
    }


async def listen_kick(
    channel_slug: str,
    on_message: MessageCallback,
    on_status: StatusCallback | None = None,
) -> None:
    """Obtiene el chatroom ID de Kick, negocia el socket y escucha mensajes en vivo."""
    channel_id, chatroom_id = await asyncio.to_thread(_obtener_datos_canal, channel_slug)
    rt_config = await asyncio.to_thread(_negociar_conexion_realtime, channel_id)

    loop = asyncio.get_running_loop()
    stop_event = threading.Event()
    error_holder: list[str] = []
    channel_name = f"chatrooms.{chatroom_id}.v2"

    def _run_ws() -> None:
        provider = rt_config["provider"]
        ws_url = rt_config["url"]
        notified_connected = False

        def mark_connected() -> None:
            nonlocal notified_connected
            if not notified_connected and on_status:
                notified_connected = True
                asyncio.run_coroutine_threadsafe(on_status("connected", None), loop)

        def on_open(ws: websocket.WebSocketApp) -> None:
            if provider == "centrifugo":
                ws.send(
                    json.dumps(
                        {
                            "id": 1,
                            "connect": {"token": rt_config["token"], "name": "js"},
                        }
                    )
                )
                ws.send(
                    json.dumps(
                        {
                            "id": 2,
                            "subscribe": {"channel": channel_name},
                        }
                    )
                )
            else:
                ws.send(
                    json.dumps(
                        {
                            "event": "pusher:subscribe",
                            "data": {"auth": "", "channel": channel_name},
                        }
                    )
                )
                mark_connected()

        def on_ws_message(ws: websocket.WebSocketApp, raw_message: str) -> None:
            if stop_event.is_set():
                ws.close()
                return

            for line in str(raw_message).splitlines():
                if not line.strip():
                    continue
                try:
                    payload = json.loads(line)
                except Exception:
                    continue

                if provider == "centrifugo":
                    if payload == {}:
                        ws.send("{}")
                        continue
                    if payload.get("error"):
                        err_info = payload["error"]
                        error_holder.append(
                            f"Centrifugo error {err_info.get('code')}: {err_info.get('message')}"
                        )
                        ws.close()
                        return
                    if payload.get("id") == 2 and "subscribe" in payload:
                        mark_connected()
                        continue
                    push = payload.get("push")
                    if push and "pub" in push:
                        env = (push["pub"] or {}).get("data") or {}
                        msg = _extraer_chat_event(
                            str(env.get("event") or ""), env.get("data")
                        )
                        if msg:
                            asyncio.run_coroutine_threadsafe(on_message(msg), loop)
                else:
                    event_name = str(payload.get("event") or "")
                    if event_name == "pusher:ping":
                        ws.send(json.dumps({"event": "pusher:pong", "data": {}}))
                        continue
                    msg = _extraer_chat_event(event_name, payload.get("data", "{}"))
                    if msg:
                        asyncio.run_coroutine_threadsafe(on_message(msg), loop)

        def on_error(_ws: websocket.WebSocketApp, err: Any) -> None:
            if not stop_event.is_set():
                error_holder.append(str(err))

        def on_close(
            _ws: websocket.WebSocketApp, close_code: Any, close_msg: Any
        ) -> None:
            if not stop_event.is_set() and close_code not in (None, 1000):
                detail = close_msg or f"código {close_code}"
                error_holder.append(f"Conexión cerrada ({detail})")

        ws_app = websocket.WebSocketApp(
            ws_url,
            on_open=on_open,
            on_message=on_ws_message,
            on_error=on_error,
            on_close=on_close,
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

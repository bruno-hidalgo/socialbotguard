"""Listener de chat público de Twitch vía IRC sobre WebSocket."""

from __future__ import annotations

import asyncio
import random
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

import websockets

TWITCH_WS_URL = "wss://irc-ws.chat.twitch.tv:443"
PRIVMSG_RE = re.compile(r"^(?:@[^ ]+ )?:([^!]+)![^ ]+ PRIVMSG #[^ ]+ :(.*)$")

MessageCallback = Callable[[dict[str, Any]], Awaitable[None]]
StatusCallback = Callable[[str, str | None], Awaitable[None]]


async def listen_twitch(
    channel: str,
    on_message: MessageCallback,
    on_status: StatusCallback | None = None,
) -> None:
    """Se conecta al IRC anónimo de Twitch y reenvía mensajes en formato estándar."""
    canal = channel.strip().lower().lstrip("#")
    nick = f"justinfan{random.randint(10000, 99999)}"

    try:
        async with websockets.connect(TWITCH_WS_URL, ping_interval=20, ping_timeout=20) as ws:
            await ws.send("PASS SCHMOOPIIE")
            await ws.send(f"NICK {nick}")
            await ws.send(f"JOIN #{canal}")

            if on_status:
                await on_status("connected", None)

            async for raw in ws:
                for line in str(raw).splitlines():
                    line = line.strip("\r\n")
                    if not line:
                        continue
                    if line.startswith("PING"):
                        await ws.send(line.replace("PING", "PONG", 1))
                        continue
                    match = PRIVMSG_RE.match(line)
                    if match:
                        username, texto = match.groups()
                        await on_message(
                            {
                                "username": username,
                                "texto": texto,
                                "timestamp": time.time(),
                                "plataforma": "twitch",
                            }
                        )
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        if on_status:
            await on_status("error", f"Error en Twitch ({canal}): {exc}")
        raise

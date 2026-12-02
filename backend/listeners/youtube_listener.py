"""Listener de chat en vivo de YouTube Live usando pytchat."""

from __future__ import annotations

import asyncio
import threading
import time
from collections.abc import Awaitable, Callable
from typing import Any

import pytchat

MessageCallback = Callable[[dict[str, Any]], Awaitable[None]]
StatusCallback = Callable[[str, str | None], Awaitable[None]]


async def listen_youtube(
    video_id: str,
    on_message: MessageCallback,
    on_status: StatusCallback | None = None,
) -> None:
    """Lee el chat en vivo de un video de YouTube de forma no bloqueante."""
    loop = asyncio.get_running_loop()
    stop_event = threading.Event()
    error_holder: list[str] = []

    def _run_pytchat() -> None:
        chat = None
        try:
            chat = pytchat.create(video_id=video_id, interruptable=False)
            if on_status:
                asyncio.run_coroutine_threadsafe(on_status("connected", None), loop)

            while not stop_event.is_set() and chat.is_alive():
                items = chat.get().sync_items()
                for item in items:
                    if stop_event.is_set():
                        break
                    author = getattr(item, "author", None)
                    username = str(getattr(author, "name", "anonimo") or "anonimo")
                    texto = str(getattr(item, "message", "") or "")
                    if not texto:
                        continue
                    asyncio.run_coroutine_threadsafe(
                        on_message(
                            {
                                "username": username,
                                "texto": texto,
                                "timestamp": time.time(),
                                "plataforma": "youtube",
                            }
                        ),
                        loop,
                    )
                time.sleep(0.35)
        except Exception as exc:
            if not stop_event.is_set():
                error_holder.append(str(exc))
        finally:
            if chat is not None:
                try:
                    chat.terminate()
                except Exception:
                    pass

    try:
        await asyncio.to_thread(_run_pytchat)
        if error_holder and not stop_event.is_set():
            msg = f"Error en YouTube ({video_id}): {error_holder[-1]}"
            if on_status:
                await on_status("error", msg)
            raise RuntimeError(msg)
    except asyncio.CancelledError:
        stop_event.set()
        raise
    finally:
        stop_event.set()

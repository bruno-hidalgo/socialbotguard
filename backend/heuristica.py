"""Motor heurístico para detección en tiempo real de bots y spam."""

from __future__ import annotations

import difflib
import re
from collections import defaultdict, deque
from dataclasses import dataclass, field
from typing import Any

LEET_TABLE = str.maketrans(
    {
        "0": "o",
        "1": "i",
        "3": "e",
        "4": "a",
        "5": "s",
        "7": "t",
        "@": "a",
        "$": "s",
    }
)

URL_PATTERN = re.compile(r"(https?://\S+|www\.\S+)", re.IGNORECASE)


def normalizar_texto(texto: str) -> str:
    """Normaliza el texto: minúsculas, limpieza de leetspeak y colapso de repeticiones."""
    limpio = texto.strip().lower().translate(LEET_TABLE)
    limpio = re.sub(r"(.)\1+", r"\1", limpio)
    return " ".join(limpio.split())


def es_mayuscula_sostenida(texto: str, minimo_letras: int = 6) -> bool:
    """Evalúa antes de normalizar si el mensaje tiene >= 6 letras y está en mayúsculas."""
    letras = [c for c in texto if c.isalpha()]
    return len(letras) >= minimo_letras and all(c.isupper() for c in letras)


@dataclass
class UserWindow:
    """Estado en RAM de un usuario por plataforma."""

    timestamps: deque[float] = field(default_factory=deque)
    mensajes_normalizados: deque[str] = field(default_factory=lambda: deque(maxlen=5))
    estado: str = "activo"  # activo | silenciado | falso_positivo


class MotorHeuristico:
    """Evalúa mensajes estandarizados aplicando las 3 reglas heurísticas."""

    def __init__(
        self,
        ventana_segundos: float = 5.0,
        min_mensajes_frecuencia: int = 3,
        umbral_similitud: float = 0.80,
        umbral_bot: int = 50,
    ) -> None:
        self.ventana_segundos = ventana_segundos
        self.min_mensajes_frecuencia = min_mensajes_frecuencia
        self.umbral_similitud = umbral_similitud
        self.umbral_bot = umbral_bot
        self._usuarios: dict[tuple[str, str], UserWindow] = defaultdict(UserWindow)

    def reset(self) -> None:
        """Limpia la caché en memoria (útil para pruebas o reinicio de stream)."""
        self._usuarios.clear()

    def set_user_state(self, plataforma: str, username: str, estado: str) -> None:
        """Actualiza el estado de moderación de un usuario en memoria."""
        key = (plataforma.lower(), username.lower())
        self._usuarios[key].estado = estado

    def get_user_state(self, plataforma: str, username: str) -> str:
        """Obtiene el estado de moderación en memoria para un usuario."""
        key = (plataforma.lower(), username.lower())
        return self._usuarios[key].estado

    def evaluar(self, mensaje: dict[str, Any]) -> dict[str, Any]:
        """Evalúa un mensaje estándar y devuelve el resultado de riesgo (0-100)."""
        username = str(mensaje.get("username", "anonimo")).strip() or "anonimo"
        texto = str(mensaje.get("texto", ""))
        timestamp = float(mensaje.get("timestamp", 0.0))
        plataforma = str(mensaje.get("plataforma", "local")).strip().lower() or "local"

        key = (plataforma, username.lower())
        user = self._usuarios[key]

        # Regla 3: evaluar mayúsculas sostenidas antes de convertir a minúsculas
        tiene_enlace = bool(URL_PATTERN.search(texto))
        tiene_mayusculas = es_mayuscula_sostenida(texto)

        texto_norm = normalizar_texto(texto)

        # Regla 1: Frecuencia (>= 3 mensajes en < 5.0 segundos) -> +40%
        while user.timestamps and (timestamp - user.timestamps[0]) >= self.ventana_segundos:
            user.timestamps.popleft()
        user.timestamps.append(timestamp)

        riesgo = 0
        motivos: list[str] = []

        if len(user.timestamps) >= self.min_mensajes_frecuencia:
            riesgo += 40
            motivos.append("Frecuencia alta (>=3 msgs en <5s)")

        # Regla 2: Similitud léxica (> 0.80 contra últimos 5 mensajes) -> +50%
        similitud_max = 0.0
        for previo in user.mensajes_normalizados:
            if not texto_norm and not previo:
                continue
            ratio = difflib.SequenceMatcher(None, texto_norm, previo).ratio()
            if ratio > similitud_max:
                similitud_max = ratio

        if similitud_max > self.umbral_similitud:
            riesgo += 50
            motivos.append(f"Similitud léxica ({int(similitud_max * 100)}%)")

        # Guardar mensaje normalizado en ventana de últimos 5
        user.mensajes_normalizados.append(texto_norm)

        # Regla 3: Patrones sospechosos (enlace o mayúsculas sostenidas) -> +20%
        if tiene_enlace or tiene_mayusculas:
            riesgo += 20
            detalles = []
            if tiene_enlace:
                detalles.append("enlace")
            if tiene_mayusculas:
                detalles.append("mayúsculas sostenidas")
            motivos.append(f"Patrón sospechoso ({', '.join(detalles)})")

        riesgo_total = min(riesgo, 100)

        if user.estado == "falso_positivo":
            es_bot = False
            riesgo_total = min(riesgo_total, self.umbral_bot - 1)
            motivos.append("Marcado como falso positivo")
        elif user.estado == "silenciado":
            es_bot = True
            riesgo_total = max(riesgo_total, 100)
            motivos.append("Usuario silenciado")
        else:
            es_bot = riesgo_total >= self.umbral_bot

        return {
            "username": username,
            "texto": texto,
            "texto_normalizado": texto_norm,
            "timestamp": timestamp,
            "plataforma": plataforma,
            "riesgo": riesgo_total,
            "es_bot": es_bot,
            "motivos": motivos,
            "estado_usuario": user.estado,
        }

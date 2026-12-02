"""Motor heurístico para detección en tiempo real de bots, spam y ataques coordinados."""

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
    """Evalúa mensajes estandarizados aplicando reglas individuales, globales y listas dinámicas."""

    def __init__(
        self,
        ventana_segundos: float = 5.0,
        min_mensajes_frecuencia: int = 3,
        umbral_similitud: float = 0.80,
        umbral_bot: int = 50,
        ventana_raid_segundos: float = 10.0,
        min_cuentas_raid: int = 3,
    ) -> None:
        self.ventana_segundos = ventana_segundos
        self.min_mensajes_frecuencia = min_mensajes_frecuencia
        self.umbral_similitud = umbral_similitud
        self.umbral_bot = umbral_bot
        self.ventana_raid_segundos = ventana_raid_segundos
        self.min_cuentas_raid = min_cuentas_raid
        self._usuarios: dict[tuple[str, str], UserWindow] = defaultdict(UserWindow)
        # Ventana global: (timestamp, (plataforma, username_lower), texto_normalizado)
        self._ventana_global: deque[tuple[float, tuple[str, str], str]] = deque(maxlen=500)
        self._blacklist: list[tuple[str, str]] = []  # (patron_original_lower, patron_norm)
        self._whitelist: list[tuple[str, str]] = []

    def reset(self) -> None:
        """Limpia la caché en memoria (útil para pruebas o reinicio de stream)."""
        self._usuarios.clear()
        self._ventana_global.clear()

    def set_rules(self, blacklist: list[str], whitelist: list[str]) -> None:
        """Actualiza en memoria las listas de patrones bloqueados y permitidos."""
        self._blacklist = [
            (p.strip().lower(), normalizar_texto(p))
            for p in blacklist
            if p.strip()
        ]
        self._whitelist = [
            (p.strip().lower(), normalizar_texto(p))
            for p in whitelist
            if p.strip()
        ]

    def set_user_state(self, plataforma: str, username: str, estado: str) -> None:
        """Actualiza el estado de moderación de un usuario en memoria."""
        key = (plataforma.lower(), username.lower())
        self._usuarios[key].estado = estado

    def get_user_state(self, plataforma: str, username: str) -> str:
        """Obtiene el estado de moderación en memoria para un usuario."""
        key = (plataforma.lower(), username.lower())
        return self._usuarios[key].estado

    @staticmethod
    def _match_rule(texto_lower: str, texto_norm: str, patterns: list[tuple[str, str]]) -> str | None:
        for raw_pat, norm_pat in patterns:
            if (raw_pat and raw_pat in texto_lower) or (norm_pat and norm_pat in texto_norm):
                return raw_pat
        return None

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

        texto_lower = texto.strip().lower()
        texto_norm = normalizar_texto(texto)

        # Regla 1: Frecuencia (>= 3 mensajes del mismo usuario en < 5.0 segundos) -> +40%
        while user.timestamps and (timestamp - user.timestamps[0]) >= self.ventana_segundos:
            user.timestamps.popleft()
        user.timestamps.append(timestamp)

        riesgo = 0
        motivos: list[str] = []

        if len(user.timestamps) >= self.min_mensajes_frecuencia:
            riesgo += 40
            motivos.append("Frecuencia alta (>=3 msgs en <5s)")

        # Regla 2: Similitud léxica (> 0.80 contra últimos 5 mensajes del usuario) -> +50%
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

        # Guardar mensaje normalizado en ventana de últimos 5 del usuario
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

        # Regla 4 (Decisión): Detección de ataque coordinado entre distintas cuentas -> +50%
        while (
            self._ventana_global
            and (timestamp - self._ventana_global[0][0]) >= self.ventana_raid_segundos
        ):
            self._ventana_global.popleft()
        self._ventana_global.append((timestamp, key, texto_norm))

        es_raid = False
        if len(texto_norm) >= 4:
            cuentas_distintas = {
                ukey for _ts, ukey, norm in self._ventana_global if norm == texto_norm
            }
            if len(cuentas_distintas) >= self.min_cuentas_raid:
                es_raid = True
                riesgo += 50
                motivos.append(
                    f"Ataque coordinado ({len(cuentas_distintas)} cuentas repetidas)"
                )

        # Listas dinámicas (Blacklist / Whitelist)
        whitelist_hit = self._match_rule(texto_lower, texto_norm, self._whitelist)
        blacklist_hit = self._match_rule(texto_lower, texto_norm, self._blacklist)

        if blacklist_hit and not whitelist_hit:
            riesgo += 60
            motivos.append(f"Lista negra ({blacklist_hit})")

        riesgo_total = min(riesgo, 100)

        if user.estado == "silenciado":
            es_bot = True
            riesgo_total = max(riesgo_total, 100)
            motivos.append("Usuario silenciado")
        elif whitelist_hit:
            es_bot = False
            riesgo_total = 0
            es_raid = False
            motivos = [f"Lista blanca ({whitelist_hit})"]
        elif user.estado == "falso_positivo":
            es_bot = False
            riesgo_total = min(riesgo_total, self.umbral_bot - 1)
            motivos.append("Marcado como falso positivo")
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
            "es_raid": es_raid,
            "motivos": motivos,
            "estado_usuario": user.estado,
        }

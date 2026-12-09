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
EMOTE_TOKEN_PATTERN = re.compile(r"(?::[a-z0-9_+-]{2,}:|\[emote:\d+:[^\]]+\])", re.IGNORECASE)
SPAM_PHRASE_PATTERN = re.compile(
    r"\b("
    r"gana\s+(seguidores|dinero|plata|cripto|saldo|robux|diamantes|premios?)|"
    r"(dinero|cripto|seguidores|saldo|codigo|promo)\s+gratis|"
    r"reclama\s+(tu\s+)?premio|"
    r"sigueme\s+y\s+te\s+sigo|"
    r"visita\s+mi\s+canal|"
    r"link\s+en\s+(mi\s+)?(bio|perfil)|"
    r"free\s+(followers|viewers|crypto|money|robux)|"
    r"buy\s+(followers|viewers|subs)|"
    r"cheap\s+(viewers|followers)"
    r")\b",
    re.IGNORECASE,
)

COMMON_REACTIONS = frozenset(
    {
        "a",
        "ja",
        "jaja",
        "jajaja",
        "jajajaja",
        "je",
        "jeje",
        "xd",
        "gg",
        "wp",
        "f",
        "w",
        "l",
        "si",
        "no",
        "ok",
        "ya",
        "hola",
        "buenas",
        "saludos",
        "dale",
        "vamos",
        "grande",
        "crack",
        "god",
        "bro",
        "wtf",
        "omg",
        "lol",
        "lmao",
        "uff",
        "epico",
        "brutal",
        "que",
        "quien",
        "como",
        "donde",
        "porque",
        "gracias",
        "rip",
        "nice",
        "ez",
        "goat",
        "top",
        "real",
        "facto",
        "factos",
        "basado",
        "triste",
        "buena",
        "malo",
        "bien",
        "mal",
        "claro",
        "obvio",
        "cierto",
        "verdad",
        "exacto",
        "amigo",
        "mano",
        "pana",
        "parce",
        "wey",
        "che",
        "hola chat",
        "buenas noches",
        "buenos dias",
    }
)


def normalizar_texto(texto: str) -> str:
    """Normaliza el texto: minúsculas, limpieza de leetspeak y colapso de repeticiones."""
    limpio = texto.strip().lower().translate(LEET_TABLE)
    limpio = re.sub(r"(.)\1+", r"\1", limpio)
    return " ".join(limpio.split())


def es_reaccion_humana(texto: str, texto_norm: str) -> bool:
    """Detecta emotes puros o reacciones cortas típicas de chat humano en vivo."""
    sin_emotes = EMOTE_TOKEN_PATTERN.sub(" ", texto).strip()
    if not sin_emotes:
        return True

    norm_sin_emotes = normalizar_texto(sin_emotes)
    # Quitar puntuación simple para evaluar si es una reacción corta común
    solo_palabras = re.sub(r"[^\w\s]", "", norm_sin_emotes).strip()
    if not solo_palabras:
        return True

    if solo_palabras in COMMON_REACTIONS:
        return True

    # Risas tipo "jajajaja", "hahaha", "jsjsjs", "ksksks"
    if re.fullmatch(r"(?:[jh][aei]|[jks]s){2,}[a-z]?", solo_palabras):
        return True

    # Una sola palabra corta (< 10 caracteres) sin enlaces
    if " " not in solo_palabras and len(solo_palabras) < 10:
        return True

    return False


def tiene_repeticion_interna(texto_norm: str, minimo: int = 4) -> bool:
    """Detecta si el mismo token se repite >= 4 veces dentro de un mismo mensaje."""
    tokens = [t for t in re.findall(r"[a-z0-9]{2,}", texto_norm)]
    if len(tokens) < minimo:
        return False
    conteos: dict[str, int] = defaultdict(int)
    for t in tokens:
        conteos[t] += 1
        if conteos[t] >= minimo:
            return True
    return False


def es_mayuscula_sostenida(texto: str, minimo_letras: int = 6) -> bool:
    """Evalúa antes de normalizar si el mensaje tiene >= 6 letras y está en mayúsculas (ignorando emotes y URLs)."""
    limpio = URL_PATTERN.sub(" ", EMOTE_TOKEN_PATTERN.sub(" ", texto))
    letras = [c for c in limpio if c.isalpha()]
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
        reaccion_humana = (not tiene_enlace) and es_reaccion_humana(texto, texto_norm)
        tiene_frase_spam = bool(SPAM_PHRASE_PATTERN.search(texto_norm))
        tiene_rep_interna = tiene_repeticion_interna(texto_norm)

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
        # (Para reacciones humanas muy cortas solo penaliza si además hay frecuencia alta o repetición >= 2 previas)
        similitud_max = 0.0
        previos_similares = 0
        for previo in user.mensajes_normalizados:
            if not texto_norm and not previo:
                continue
            ratio = difflib.SequenceMatcher(None, texto_norm, previo).ratio()
            if ratio > similitud_max:
                similitud_max = ratio
            if ratio > self.umbral_similitud:
                previos_similares += 1

        if similitud_max > self.umbral_similitud:
            if not reaccion_humana or previos_similares >= 2 or len(user.timestamps) >= self.min_mensajes_frecuencia:
                riesgo += 50
                motivos.append(f"Similitud léxica ({int(similitud_max * 100)}%)")

        # Guardar mensaje normalizado en ventana de últimos 5 del usuario
        user.mensajes_normalizados.append(texto_norm)

        # Regla 3: Patrones sospechosos y spam evidente desde el primer mensaje
        detalles_patron: list[str] = []
        if tiene_enlace and (tiene_mayusculas or tiene_frase_spam):
            riesgo += 55
            detalles_patron.append("enlace")
            if tiene_mayusculas:
                detalles_patron.append("mayúsculas sostenidas")
            if tiene_frase_spam:
                detalles_patron.append("frase promocional/spam")
        else:
            if tiene_enlace:
                riesgo += 35
                detalles_patron.append("enlace")
            if tiene_frase_spam:
                riesgo += 35
                detalles_patron.append("frase promocional/spam")
            if tiene_mayusculas and not reaccion_humana:
                riesgo += 20
                detalles_patron.append("mayúsculas sostenidas")

        if tiene_rep_interna:
            riesgo += 30
            detalles_patron.append("repetición excesiva")

        if detalles_patron:
            motivos.append(f"Patrón sospechoso ({', '.join(detalles_patron)})")

        # Regla 4 (Decisión): Detección de ataque coordinado entre distintas cuentas -> +50%
        # Ignora emotes puros y reacciones cortas humanas (hola, jaja, vamos, etc.) para evitar falsos positivos en chats grandes
        while (
            self._ventana_global
            and (timestamp - self._ventana_global[0][0]) >= self.ventana_raid_segundos
        ):
            self._ventana_global.popleft()

        es_raid = False
        elegible_raid = (not reaccion_humana) and (len(texto_norm) >= 10 or tiene_enlace)
        if elegible_raid:
            self._ventana_global.append((timestamp, key, texto_norm))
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

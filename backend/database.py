"""Capa de persistencia: SQLite local por defecto y PostgreSQL/Supabase opcional."""

from __future__ import annotations

import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_SQLITE_PATH = BASE_DIR / "socialbotguard.db"


class DatabaseManager:
    """Administra usuarios y alertas en SQLite local o PostgreSQL."""

    def __init__(self, database_url: str | None = None) -> None:
        raw_url = (database_url or os.getenv("DATABASE_URL") or "").strip()
        if not raw_url:
            raw_url = f"sqlite:///{DEFAULT_SQLITE_PATH}"

        self.database_url = raw_url
        self.is_postgres = raw_url.startswith(("postgresql://", "postgres://"))
        self.backend_name = "postgres" if self.is_postgres else "sqlite"
        self._lock = threading.Lock()
        self._sqlite_path = self._parse_sqlite_path(raw_url) if not self.is_postgres else None

    @staticmethod
    def _parse_sqlite_path(url: str) -> str:
        if url.startswith("sqlite:///"):
            path_part = url[len("sqlite:///") :]
            if path_part == ":memory:":
                return ":memory:"
            p = Path(path_part)
            if not p.is_absolute():
                p = BASE_DIR / p
            p.parent.mkdir(parents=True, exist_ok=True)
            return str(p)
        return str(DEFAULT_SQLITE_PATH)

    def _connect(self) -> Any:
        if self.is_postgres:
            try:
                import psycopg  # type: ignore
                from psycopg.rows import dict_row  # type: ignore
            except ImportError as exc:
                raise RuntimeError(
                    "DATABASE_URL apunta a PostgreSQL pero falta 'psycopg'. "
                    "Instálalo con: pip install 'psycopg[binary]'"
                ) from exc
            return psycopg.connect(self.database_url, row_factory=dict_row)

        conn = sqlite3.connect(self._sqlite_path or str(DEFAULT_SQLITE_PATH), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def init_db(self) -> None:
        """Crea las tablas usuarios y alertas si no existen."""
        with self._lock:
            with self._connect() as conn:
                if self.is_postgres:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            CREATE TABLE IF NOT EXISTS usuarios (
                                id SERIAL PRIMARY KEY,
                                username TEXT NOT NULL,
                                plataforma TEXT NOT NULL,
                                riesgo_acumulado INTEGER NOT NULL DEFAULT 0,
                                estado TEXT NOT NULL DEFAULT 'activo',
                                UNIQUE (username, plataforma)
                            );
                            """
                        )
                        cur.execute(
                            """
                            CREATE TABLE IF NOT EXISTS alertas (
                                id SERIAL PRIMARY KEY,
                                usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
                                plataforma TEXT NOT NULL,
                                nivel_riesgo INTEGER NOT NULL,
                                motivo TEXT NOT NULL,
                                fecha_alerta TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                                texto_evidencia TEXT NOT NULL
                            );
                            """
                        )
                    conn.commit()
                else:
                    conn.execute(
                        """
                        CREATE TABLE IF NOT EXISTS usuarios (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            username TEXT NOT NULL,
                            plataforma TEXT NOT NULL,
                            riesgo_acumulado INTEGER NOT NULL DEFAULT 0,
                            estado TEXT NOT NULL DEFAULT 'activo',
                            UNIQUE (username, plataforma)
                        );
                        """
                    )
                    conn.execute(
                        """
                        CREATE TABLE IF NOT EXISTS alertas (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
                            plataforma TEXT NOT NULL,
                            nivel_riesgo INTEGER NOT NULL,
                            motivo TEXT NOT NULL,
                            fecha_alerta TEXT NOT NULL,
                            texto_evidencia TEXT NOT NULL
                        );
                        """
                    )
                    conn.commit()

    def registrar_mensaje_evaluado(
        self,
        username: str,
        plataforma: str,
        riesgo: int,
        es_bot: bool,
        motivos: list[str],
        texto: str,
    ) -> dict[str, Any]:
        """Actualiza metadatos del usuario y persiste alerta solo si es bot/spam."""
        fecha_iso = datetime.now(timezone.utc).isoformat()
        motivo_str = "; ".join(motivos) if motivos else "Riesgo heurístico detectado"

        with self._lock:
            with self._connect() as conn:
                usuario_id, estado = self._upsert_usuario(conn, username, plataforma, riesgo if es_bot else 0)
                alerta_id: int | None = None
                if es_bot:
                    alerta_id = self._insert_alerta(
                        conn,
                        usuario_id=usuario_id,
                        plataforma=plataforma,
                        nivel_riesgo=riesgo,
                        motivo=motivo_str,
                        fecha_alerta=fecha_iso,
                        texto_evidencia=texto,
                    )
                conn.commit()
                return {
                    "usuario_id": usuario_id,
                    "estado_usuario": estado,
                    "alerta_id": alerta_id,
                }

    def actualizar_estado_usuario(
        self,
        username: str,
        plataforma: str,
        nuevo_estado: str,
    ) -> dict[str, Any]:
        """Actualiza el estado de moderación de un usuario (silenciado / falso_positivo / activo)."""
        with self._lock:
            with self._connect() as conn:
                if self.is_postgres:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO usuarios (username, plataforma, riesgo_acumulado, estado)
                            VALUES (%s, %s, 0, %s)
                            ON CONFLICT (username, plataforma)
                            DO UPDATE SET estado = EXCLUDED.estado
                            RETURNING id, username, plataforma, riesgo_acumulado, estado;
                            """,
                            (username, plataforma, nuevo_estado),
                        )
                        row = dict(cur.fetchone())
                else:
                    conn.execute(
                        """
                        INSERT INTO usuarios (username, plataforma, riesgo_acumulado, estado)
                        VALUES (?, ?, 0, ?)
                        ON CONFLICT (username, plataforma)
                        DO UPDATE SET estado = excluded.estado;
                        """,
                        (username, plataforma, nuevo_estado),
                    )
                    cur = conn.execute(
                        "SELECT id, username, plataforma, riesgo_acumulado, estado FROM usuarios WHERE username = ? AND plataforma = ?",
                        (username, plataforma),
                    )
                    row = dict(cur.fetchone())
                conn.commit()
                return row

    def listar_alertas(self, limite: int = 50) -> list[dict[str, Any]]:
        """Devuelve las últimas alertas registradas."""
        with self._lock:
            with self._connect() as conn:
                if self.is_postgres:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT a.id, u.username, a.plataforma, a.nivel_riesgo, a.motivo,
                                   a.fecha_alerta, a.texto_evidencia, u.estado AS estado_usuario
                            FROM alertas a
                            JOIN usuarios u ON u.id = a.usuario_id
                            ORDER BY a.id DESC
                            LIMIT %s;
                            """,
                            (limite,),
                        )
                        rows = [dict(r) for r in cur.fetchall()]
                        for row in rows:
                            if hasattr(row["fecha_alerta"], "isoformat"):
                                row["fecha_alerta"] = row["fecha_alerta"].isoformat()
                        return rows
                cur = conn.execute(
                    """
                    SELECT a.id, u.username, a.plataforma, a.nivel_riesgo, a.motivo,
                           a.fecha_alerta, a.texto_evidencia, u.estado AS estado_usuario
                    FROM alertas a
                    JOIN usuarios u ON u.id = a.usuario_id
                    ORDER BY a.id DESC
                    LIMIT ?;
                    """,
                    (limite,),
                )
                return [dict(r) for r in cur.fetchall()]

    def _upsert_usuario(
        self,
        conn: Any,
        username: str,
        plataforma: str,
        riesgo_incremento: int,
    ) -> tuple[int, str]:
        if self.is_postgres:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO usuarios (username, plataforma, riesgo_acumulado, estado)
                    VALUES (%s, %s, %s, 'activo')
                    ON CONFLICT (username, plataforma)
                    DO UPDATE SET riesgo_acumulado = usuarios.riesgo_acumulado + EXCLUDED.riesgo_acumulado
                    RETURNING id, estado;
                    """,
                    (username, plataforma, riesgo_incremento),
                )
                row = cur.fetchone()
                return int(row["id"]), str(row["estado"])

        conn.execute(
            """
            INSERT INTO usuarios (username, plataforma, riesgo_acumulado, estado)
            VALUES (?, ?, ?, 'activo')
            ON CONFLICT (username, plataforma)
            DO UPDATE SET riesgo_acumulado = usuarios.riesgo_acumulado + excluded.riesgo_acumulado;
            """,
            (username, plataforma, riesgo_incremento),
        )
        cur = conn.execute(
            "SELECT id, estado FROM usuarios WHERE username = ? AND plataforma = ?",
            (username, plataforma),
        )
        row = cur.fetchone()
        return int(row["id"]), str(row["estado"])

    def _insert_alerta(
        self,
        conn: Any,
        usuario_id: int,
        plataforma: str,
        nivel_riesgo: int,
        motivo: str,
        fecha_alerta: str,
        texto_evidencia: str,
    ) -> int:
        if self.is_postgres:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO alertas (usuario_id, plataforma, nivel_riesgo, motivo, fecha_alerta, texto_evidencia)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (usuario_id, plataforma, nivel_riesgo, motivo, fecha_alerta, texto_evidencia),
                )
                return int(cur.fetchone()["id"])

        cur = conn.execute(
            """
            INSERT INTO alertas (usuario_id, plataforma, nivel_riesgo, motivo, fecha_alerta, texto_evidencia)
            VALUES (?, ?, ?, ?, ?, ?);
            """,
            (usuario_id, plataforma, nivel_riesgo, motivo, fecha_alerta, texto_evidencia),
        )
        return int(cur.lastrowid)

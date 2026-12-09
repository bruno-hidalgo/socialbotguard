"""Pruebas unitarias y de integración para SocialBotGuard."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from heuristica import MotorHeuristico, es_mayuscula_sostenida, normalizar_texto
from listeners.kick_listener import _extraer_chat_event
from main import create_app
from platform_router import parse_stream_url


def test_normalizacion_leetspeak_y_repeticiones() -> None:
    assert normalizar_texto("H0000L4444 AM1G0$") == "hola amigos"
    assert normalizar_texto("C0MPR444 B075") == "compra bots"
    assert normalizar_texto("spaaaam   yaaa") == "spam ya"


def test_mayusculas_sostenidas_antes_de_normalizar() -> None:
    assert es_mayuscula_sostenida("COMPRA BOTS") is True
    assert es_mayuscula_sostenida("HOLA!") is False  # solo 4 letras
    assert es_mayuscula_sostenida("Hola Amigos") is False


def test_regla_frecuencia_y_tope_100() -> None:
    motor = MotorHeuristico()
    r1 = motor.evaluar({"username": "bot1", "texto": "uno", "timestamp": 10.0, "plataforma": "twitch"})
    r2 = motor.evaluar({"username": "bot1", "texto": "dos diferente", "timestamp": 11.0, "plataforma": "twitch"})
    r3 = motor.evaluar({"username": "bot1", "texto": "COMPRA EN https://spam.test", "timestamp": 12.0, "plataforma": "twitch"})

    assert r1["riesgo"] == 0
    assert r1["es_bot"] is False
    assert r2["riesgo"] == 0
    # Tercero en <5s (+40) + enlace y mayúsculas (+55) = 95 -> BOT
    assert r3["riesgo"] >= 60
    assert r3["es_bot"] is True


def test_regla_similitud_y_tope_maximo() -> None:
    motor = MotorHeuristico()
    motor.evaluar(
        {"username": "spammer", "texto": "visita mi canal https://evil.test", "timestamp": 1.0, "plataforma": "kick"}
    )
    motor.evaluar({"username": "spammer", "texto": "otra cosa nada que ver", "timestamp": 2.0, "plataforma": "kick"})
    # Tercer mensaje en <5s (+40) + similitud > 80% (+50) + enlace (+20) = 110 -> cap 100
    r = motor.evaluar(
        {
            "username": "spammer",
            "texto": "v1s1ta m1 c4nal https://evil.test",
            "timestamp": 3.0,
            "plataforma": "kick",
        }
    )
    assert r["riesgo"] == 100
    assert r["es_bot"] is True


def test_parse_stream_url() -> None:
    assert parse_stream_url("https://www.twitch.tv/auronplay") == ("twitch", "auronplay")
    assert parse_stream_url("https://kick.com/westcol") == ("kick", "westcol")
    assert parse_stream_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == ("youtube", "dQw4w9WgXcQ")
    assert parse_stream_url("https://youtu.be/dQw4w9WgXcQ") == ("youtube", "dQw4w9WgXcQ")
    assert parse_stream_url("https://youtube.com/live/dQw4w9WgXcQ") == ("youtube", "dQw4w9WgXcQ")

    with pytest.raises(ValueError):
        parse_stream_url("https://example.com/no-soportado")


def test_kick_extraer_chat_event() -> None:
    msg = _extraer_chat_event(
        "App\\Events\\ChatMessageEvent",
        {"sender": {"username": "viewer1"}, "content": "hola [emote:37226:KEKW]"},
    )
    assert msg is not None
    assert msg["username"] == "viewer1"
    assert msg["texto"] == "hola :KEKW:"
    assert msg["plataforma"] == "kick"
    assert _extraer_chat_event("App\\Events\\MessageDeletedEvent", {}) is None


def test_api_local_sqlite_y_moderacion(tmp_path) -> None:
    db_file = tmp_path / "test_socialbotguard.db"
    app = create_app(database_url=f"sqlite:///{db_file}")

    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["database"] == "sqlite"

        # Simular ráfaga de spam
        sim = client.post(
            "/api/simulate",
            json={
                "username": "bot_feria",
                "texto": "GANA DINERO EN https://bots.example",
                "plataforma": "local",
                "repeticiones": 3,
                "intervalo_ms": 0,
            },
        )
        assert sim.status_code == 200
        data = sim.json()
        assert data["procesados"] == 3
        assert data["eventos"][-1]["es_bot"] is True
        assert data["metrics"]["spam_bloqueado"] >= 1

        # Verificar alertas persistidas en SQLite
        alerts = client.get("/api/alerts")
        assert alerts.status_code == 200
        assert len(alerts.json()["alerts"]) >= 1

        # Marcar como falso positivo
        mod = client.post(
            "/api/moderation/action",
            json={"username": "bot_feria", "plataforma": "local", "action": "false_positive"},
        )
        assert mod.status_code == 200
        assert mod.json()["usuario"]["estado"] == "falso_positivo"

        # Silenciado en lote
        batch = client.post(
            "/api/moderation/batch",
            json={
                "targets": [{"username": "bot_feria", "plataforma": "local"}],
                "action": "mute",
            },
        )
        assert batch.status_code == 200
        assert batch.json()["actualizados"] == 1

        # Verificar WebSocket snapshot
        with client.websocket_connect("/ws") as ws:
            snap = ws.receive_json()
            assert snap["type"] == "snapshot"
            assert "metrics" in snap["data"]
            assert "salud" in snap["data"]["metrics"]

        # Crear regla blacklist y whitelist
        r_black = client.post("/api/rules", json={"tipo": "blacklist", "patron": "cripto gratis"})
        assert r_black.status_code == 200
        black_id = r_black.json()["rule"]["id"]

        sim_rule = client.post(
            "/api/simulate",
            json={"username": "user_norm", "texto": "gana cripto gratis hoy", "plataforma": "local"},
        )
        assert sim_rule.status_code == 200
        assert sim_rule.json()["eventos"][0]["es_bot"] is True

        r_white = client.post("/api/rules", json={"tipo": "whitelist", "patron": "!sorteo"})
        assert r_white.status_code == 200
        sim_white = client.post(
            "/api/simulate",
            json={"username": "viewer_sorteo", "texto": "!SORTEO ACTIVO YA", "plataforma": "local"},
        )
        assert sim_white.status_code == 200
        assert sim_white.json()["eventos"][0]["es_bot"] is False

        assert client.delete(f"/api/rules/{black_id}").status_code == 200

        # Usuarios reincidentes y exportación CSV / JSON
        users_res = client.get("/api/users?solo_reincidentes=true")
        assert users_res.status_code == 200
        assert len(users_res.json()["users"]) >= 1

        csv_res = client.get("/api/export/alerts?format=csv")
        assert csv_res.status_code == 200
        assert "texto_evidencia" in csv_res.text

        json_res = client.get("/api/export/alerts?format=json")
        assert json_res.status_code == 200
        assert len(json_res.json()["alerts"]) >= 1


def test_deteccion_ataque_coordinado_raid() -> None:
    motor = MotorHeuristico()
    r1 = motor.evaluar({"username": "cuentabot1", "texto": "reclama premio ya", "timestamp": 100.0, "plataforma": "kick"})
    r2 = motor.evaluar({"username": "cuentabot2", "texto": "reclama premio ya", "timestamp": 101.0, "plataforma": "kick"})
    r3 = motor.evaluar({"username": "cuentabot3", "texto": "r3clama pr3mio ya", "timestamp": 102.0, "plataforma": "kick"})

    assert r1["es_bot"] is False
    assert r2["es_bot"] is False
    assert r3["es_bot"] is True
    assert r3["es_raid"] is True
    assert r3["riesgo"] >= 50


def test_reacciones_humanas_no_disparan_raid() -> None:
    motor = MotorHeuristico()
    for idx, texto in enumerate(["hola", "hola", "hola", "hola", ":KEKW:", ":KEKW:", ":KEKW:", "jajajaja", "jajajaja", "jajajaja"]):
        r = motor.evaluar(
            {"username": f"humano_{idx}", "texto": texto, "timestamp": 200.0 + idx * 0.2, "plataforma": "kick"}
        )
        assert r["es_bot"] is False
        assert r["es_raid"] is False


def test_spam_evidente_detectado_en_primer_mensaje() -> None:
    motor = MotorHeuristico()
    r = motor.evaluar(
        {
            "username": "promo_bot",
            "texto": "GANA SEGUIDORES GRATIS EN https://spam-demo.test",
            "timestamp": 300.0,
            "plataforma": "kick",
        }
    )
    assert r["es_bot"] is True
    assert r["riesgo"] >= 55


def test_reclasificacion_retroactiva_mueve_previos_de_seguros_a_bots(tmp_path) -> None:
    db_file = tmp_path / "test_retro.db"
    app = create_app(database_url=f"sqlite:///{db_file}")

    with TestClient(app) as client:
        # 1er y 2do mensaje de un raid entran inicialmente como seguros; el 3ro confirma raid y reclasifica los previos
        for u in ("raid_1", "raid_2", "raid_3"):
            res = client.post(
                "/api/simulate",
                json={
                    "username": u,
                    "texto": "reclama premio exclusivo ahora",
                    "plataforma": "kick",
                    "repeticiones": 1,
                    "intervalo_ms": 0,
                },
            )
            assert res.status_code == 200

        health = client.get("/api/health").json()
        assert health["metrics"]["total_procesados"] == 3
        assert health["metrics"]["trafico_seguro"] == 0
        assert health["metrics"]["spam_bloqueado"] == 3

        # Verificar que en el snapshot todos los mensajes del raid figuran como es_bot=True
        with client.websocket_connect("/ws") as ws:
            snap = ws.receive_json()
            msgs = snap["data"]["recent_messages"]
            assert len(msgs) == 3
            assert all(m["es_bot"] is True for m in msgs)

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Shield } from "lucide-react";
import { IngestionPanel } from "@/components/IngestionPanel";
import { LiveMetrics } from "@/components/LiveMetrics";
import { ModerationWall } from "@/components/ModerationWall";
import type { ChatEvent, Metrics, StreamStatus, TimelinePoint } from "@/types/chat";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";
const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ||
  API_BASE.replace(/^http/, "ws") + "/ws";

const INITIAL_STATUS: StreamStatus = {
  connected: false,
  status: "disconnected",
  plataforma: null,
  identificador: null,
  url: null,
  error: null,
};

const INITIAL_METRICS: Metrics = {
  total_procesados: 0,
  trafico_seguro: 0,
  spam_bloqueado: 0,
};

export default function DashboardPage() {
  const [streamStatus, setStreamStatus] = useState<StreamStatus>(INITIAL_STATUS);
  const [metrics, setMetrics] = useState<Metrics>(INITIAL_METRICS);
  const [messages, setMessages] = useState<ChatEvent[]>([]);
  const [timeline, setTimeline] = useState<TimelinePoint[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  const pushTimelinePoint = useCallback((isBot: boolean) => {
    const label = new Date().toLocaleTimeString("es-ES", {
      minute: "2-digit",
      second: "2-digit",
    });
    setTimeline((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last && last.label === label) {
        next[next.length - 1] = {
          ...last,
          seguros: last.seguros + (isBot ? 0 : 1),
          bots: last.bots + (isBot ? 1 : 0),
        };
      } else {
        next.push({
          label,
          seguros: isBot ? 0 : 1,
          bots: isBot ? 1 : 0,
        });
      }
      return next.slice(-15);
    });
  }, []);

  useEffect(() => {
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectWs = () => {
      if (!active) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === "snapshot") {
            setStreamStatus(payload.data.stream || INITIAL_STATUS);
            setMetrics(payload.data.metrics || INITIAL_METRICS);
            setMessages(payload.data.recent_messages || []);
            if ((payload.data.recent_messages || []).length === 0) {
              setTimeline([]);
            }
          } else if (payload.type === "chat_message") {
            const msg: ChatEvent = payload.data;
            setMessages((prev) => [msg, ...prev].slice(0, 120));
            if (payload.metrics) setMetrics(payload.metrics);
            pushTimelinePoint(msg.es_bot);
          } else if (payload.type === "stream_status") {
            setStreamStatus(payload.data);
          } else if (payload.type === "moderation_update") {
            const updatedUser = payload.data;
            if (payload.metrics) setMetrics(payload.metrics);
            setMessages((prev) =>
              prev.map((m) => {
                if (
                  m.username.toLowerCase() === String(updatedUser.username).toLowerCase() &&
                  m.plataforma === updatedUser.plataforma
                ) {
                  const estado = updatedUser.estado;
                  return {
                    ...m,
                    estado_usuario: estado,
                    es_bot: estado === "silenciado" ? true : estado === "falso_positivo" ? false : m.es_bot,
                    riesgo: estado === "silenciado" ? 100 : m.riesgo,
                  };
                }
                return m;
              })
            );
          }
        } catch {
          // Ignorar payloads inválidos
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setWsConnected(false);
        reconnectTimer = setTimeout(connectWs, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectWs();

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [pushTimelinePoint]);

  const handleConnectStream = async (url: string) => {
    const res = await fetch(`${API_BASE}/api/stream/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "No se pudo conectar al stream.");
    }
    setStreamStatus(data);
  };

  const handleDisconnectStream = async () => {
    const res = await fetch(`${API_BASE}/api/stream/disconnect`, {
      method: "POST",
    });
    if (res.ok) {
      setStreamStatus(await res.json());
    }
  };

  const handleSimulate = async (payload: {
    username: string;
    texto: string;
    plataforma: "local" | "twitch" | "kick" | "youtube";
    repeticiones: number;
    intervalo_ms: number;
  }) => {
    await fetch(`${API_BASE}/api/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  };

  const handleModerationAction = async (
    username: string,
    plataforma: string,
    action: "mute" | "false_positive"
  ) => {
    await fetch(`${API_BASE}/api/moderation/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, plataforma, action }),
    });
  };

  const handleResetMetrics = async () => {
    await fetch(`${API_BASE}/api/metrics/reset`, { method: "POST" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-slate-950">
      <header className="border-b border-slate-800/80 bg-slate-950/70 px-6 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-500/40">
              <Shield className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">
                SocialBotGuard
              </h1>
              <p className="text-xs text-slate-400">
                Detector heurístico multiplataforma de bots y spam en tiempo real
              </p>
            </div>
          </div>

          <span className="hidden rounded-full border border-slate-800 bg-slate-900 px-3 py-1 text-xs text-slate-400 sm:inline-block">
            Modo Local Activo · API {API_BASE}
          </span>
        </div>
      </header>

      {/* Grid de 3 columnas a pantalla completa */}
      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:h-[calc(100vh-65px)] lg:grid-cols-12">
        <div className="lg:col-span-3 lg:h-full lg:overflow-y-auto">
          <IngestionPanel
            streamStatus={streamStatus}
            wsConnected={wsConnected}
            onConnectStream={handleConnectStream}
            onDisconnectStream={handleDisconnectStream}
            onSimulate={handleSimulate}
          />
        </div>

        <div className="lg:col-span-6 lg:h-full lg:overflow-hidden">
          <ModerationWall
            messages={messages}
            onModerationAction={handleModerationAction}
          />
        </div>

        <div className="lg:col-span-3 lg:h-full lg:overflow-y-auto">
          <LiveMetrics
            metrics={metrics}
            timeline={timeline}
            onResetMetrics={handleResetMetrics}
          />
        </div>
      </main>
    </div>
  );
}

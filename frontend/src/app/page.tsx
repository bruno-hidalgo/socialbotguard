"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MoonIcon, SunIcon } from "@heroicons/react/24/outline";
import { IngestionPanel } from "@/components/IngestionPanel";
import { LiveMetrics } from "@/components/LiveMetrics";
import { ModerationWall } from "@/components/ModerationWall";
import type {
  ChatEvent,
  Metrics,
  StreamStatus,
  TextRule,
  TimelinePoint,
} from "@/types/chat";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "http://localhost:8000";
const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || API_BASE.replace(/^http/, "ws") + "/ws";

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
  const [streamStatus, setStreamStatus] =
    useState<StreamStatus>(INITIAL_STATUS);
  const [metrics, setMetrics] = useState<Metrics>(INITIAL_METRICS);
  const [messages, setMessages] = useState<ChatEvent[]>([]);
  const [rules, setRules] = useState<TextRule[]>([]);
  const [timeline, setTimeline] = useState<TimelinePoint[]>([]);
  const [isDark, setIsDark] = useState(true);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("sbg-theme");
    const dark = saved ? saved === "dark" : true;
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    localStorage.setItem("sbg-theme", nextDark ? "dark" : "light");
    document.documentElement.classList.toggle("dark", nextDark);
  };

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

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === "snapshot") {
            setStreamStatus(payload.data.stream || INITIAL_STATUS);
            setMetrics(payload.data.metrics || INITIAL_METRICS);
            setMessages(payload.data.recent_messages || []);
            if (payload.data.rules) setRules(payload.data.rules);
            if ((payload.data.recent_messages || []).length === 0) {
              setTimeline([]);
            }
          } else if (payload.type === "chat_message") {
            const msg: ChatEvent = payload.data;
            const reclassifiedList: ChatEvent[] = Array.isArray(
              payload.reclassified
            )
              ? payload.reclassified
              : [];
            setMessages((prev) => {
              const updatedPrev =
                reclassifiedList.length > 0
                  ? prev.map((item) => {
                      const updated = reclassifiedList.find(
                        (r) => r.id === item.id
                      );
                      return updated ? updated : item;
                    })
                  : prev;
              return [msg, ...updatedPrev].slice(0, 500);
            });
            if (payload.metrics) setMetrics(payload.metrics);
            pushTimelinePoint(msg.es_bot);
          } else if (payload.type === "stream_status") {
            setStreamStatus(payload.data);
          } else if (payload.type === "rules_update") {
            setRules(payload.data || []);
          } else if (payload.type === "moderation_update") {
            const updatedUser = payload.data;
            if (payload.metrics) setMetrics(payload.metrics);
            setMessages((prev) =>
              prev.map((m) => {
                if (
                  m.username.toLowerCase() ===
                    String(updatedUser.username).toLowerCase() &&
                  m.plataforma === updatedUser.plataforma
                ) {
                  const estado = updatedUser.estado;
                  return {
                    ...m,
                    estado_usuario: estado,
                    es_bot:
                      estado === "silenciado"
                        ? true
                        : estado === "falso_positivo"
                        ? false
                        : m.es_bot,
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
    action: "mute" | "false_positive" | "reset"
  ) => {
    await fetch(`${API_BASE}/api/moderation/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, plataforma, action }),
    });
  };

  const handleBatchModeration = async (
    targets: Array<{ username: string; plataforma: string }>,
    action: "mute" | "false_positive" | "reset"
  ) => {
    await fetch(`${API_BASE}/api/moderation/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targets, action }),
    });
  };

  const handleAddRule = async (
    tipo: "blacklist" | "whitelist",
    patron: string
  ) => {
    const res = await fetch(`${API_BASE}/api/rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo, patron }),
    });
    if (res.ok) {
      const data = await res.json();
      setRules(data.rules || []);
    }
  };

  const handleDeleteRule = async (ruleId: number) => {
    const res = await fetch(`${API_BASE}/api/rules/${ruleId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const data = await res.json();
      setRules(data.rules || []);
    }
  };

  const handleResetMetrics = async () => {
    await fetch(`${API_BASE}/api/metrics/reset`, { method: "POST" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between">
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              SocialBotGuard
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Moderación heurística de chats en vivo
            </p>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {isDark ? (
              <>
                <SunIcon className="h-4 w-4" />
                Claro
              </>
            ) : (
              <>
                <MoonIcon className="h-4 w-4" />
                Oscuro
              </>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:h-[calc(100vh-61px)] lg:grid-cols-12">
        <div className="lg:col-span-3 lg:h-full lg:overflow-y-auto">
          <IngestionPanel
            streamStatus={streamStatus}
            rules={rules}
            onConnectStream={handleConnectStream}
            onDisconnectStream={handleDisconnectStream}
            onSimulate={handleSimulate}
            onAddRule={handleAddRule}
            onDeleteRule={handleDeleteRule}
          />
        </div>

        <div className="lg:col-span-6 lg:h-full lg:overflow-hidden">
          <ModerationWall
            apiBase={API_BASE}
            messages={messages}
            onModerationAction={handleModerationAction}
            onBatchModeration={handleBatchModeration}
            onAddRule={handleAddRule}
          />
        </div>

        <div className="lg:col-span-3 lg:h-full lg:overflow-y-auto">
          <LiveMetrics
            metrics={metrics}
            timeline={timeline}
            isDark={isDark}
            onResetMetrics={handleResetMetrics}
            onModerationAction={handleModerationAction}
          />
        </div>
      </main>
    </div>
  );
}

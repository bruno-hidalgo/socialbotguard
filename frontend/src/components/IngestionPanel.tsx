"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Link2,
  Play,
  PowerOff,
  Radio,
  Send,
  Zap,
} from "lucide-react";
import type { StreamStatus } from "@/types/chat";

interface IngestionPanelProps {
  streamStatus: StreamStatus;
  wsConnected: boolean;
  onConnectStream: (url: string) => Promise<void>;
  onDisconnectStream: () => Promise<void>;
  onSimulate: (payload: {
    username: string;
    texto: string;
    plataforma: "local" | "twitch" | "kick" | "youtube";
    repeticiones: number;
    intervalo_ms: number;
  }) => Promise<void>;
}

const PLATFORM_LABELS: Record<string, { label: string; badge: string }> = {
  twitch: { label: "Twitch", badge: "bg-purple-500/20 text-purple-300 border-purple-500/40" },
  kick: { label: "Kick", badge: "bg-lime-500/20 text-lime-300 border-lime-500/40" },
  youtube: { label: "YouTube Live", badge: "bg-rose-500/20 text-rose-300 border-rose-500/40" },
  local: { label: "Simulador Local", badge: "bg-sky-500/20 text-sky-300 border-sky-500/40" },
};

export function IngestionPanel({
  streamStatus,
  wsConnected,
  onConnectStream,
  onDisconnectStream,
  onSimulate,
}: IngestionPanelProps) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [simOpen, setSimOpen] = useState(true);
  const [simUser, setSimUser] = useState("spam_bot_01");
  const [simText, setSimText] = useState("GANA SEGUIDORES GRATIS EN https://spam-demo.test");
  const [simPlatform, setSimPlatform] = useState<"local" | "twitch" | "kick" | "youtube">("local");
  const [simReps, setSimReps] = useState(3);
  const [simBusy, setSimBusy] = useState(false);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setFormError("Pega un enlace de Twitch, Kick o YouTube Live.");
      return;
    }
    setFormError(null);
    setLoading(true);
    try {
      await onConnectStream(url.trim());
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo conectar al stream.");
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    setFormError(null);
    try {
      await onDisconnectStream();
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simUser.trim() || !simText.trim()) return;
    setSimBusy(true);
    try {
      await onSimulate({
        username: simUser.trim(),
        texto: simText.trim(),
        plataforma: simPlatform,
        repeticiones: simReps,
        intervalo_ms: 80,
      });
    } finally {
      setSimBusy(false);
    }
  };

  const triggerPreset = async (preset: "safe" | "bot") => {
    setSimBusy(true);
    try {
      if (preset === "safe") {
        await onSimulate({
          username: `viewer_${Math.floor(10 + Math.random() * 89)}`,
          texto: "Buen directo! Saludos desde la demo local",
          plataforma: "local",
          repeticiones: 1,
          intervalo_ms: 0,
        });
      } else {
        await onSimulate({
          username: "bot_flood_99",
          texto: "COMPRA BOTS BARATOS EN https://promo-spam.test",
          plataforma: "local",
          repeticiones: 4,
          intervalo_ms: 60,
        });
      }
    } finally {
      setSimBusy(false);
    }
  };

  const isActive = streamStatus.status === "connected" || streamStatus.status === "connecting";
  const platformInfo = streamStatus.plataforma
    ? PLATFORM_LABELS[streamStatus.plataforma]
    : null;

  return (
    <aside className="flex h-full flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl backdrop-blur">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Panel de Ingestión
          </h2>
          <p className="text-xs text-slate-400">Conexión multiplataforma en vivo</p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            wsConnected
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              : "border-amber-500/40 bg-amber-500/15 text-amber-300"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              wsConnected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
            }`}
          />
          {wsConnected ? "WS Activo" : "WS Reconectando"}
        </span>
      </div>

      {/* Formulario URL */}
      <form onSubmit={handleAnalyze} className="space-y-3">
        <label className="block text-xs font-medium text-slate-300">
          Pega el enlace del Live (Twitch, Kick, YouTube)
        </label>
        <div className="relative">
          <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://twitch.tv/canal o kick.com/canal"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Play className="h-4 w-4" />
            {loading && !isActive ? "Conectando..." : "Analizar Stream"}
          </button>

          {isActive && (
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={loading}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2.5 text-sm font-medium text-rose-300 transition hover:bg-rose-500/25"
              title="Desconectar stream actual"
            >
              <PowerOff className="h-4 w-4" />
              Detener
            </button>
          )}
        </div>

        {formError && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {formError}
          </p>
        )}
      </form>

      {/* Indicador de estado del stream */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Radio
              className={`h-4 w-4 ${
                streamStatus.status === "connected"
                  ? "text-emerald-400 animate-pulse"
                  : streamStatus.status === "connecting"
                  ? "text-amber-400 animate-spin"
                  : streamStatus.status === "error"
                  ? "text-rose-400"
                  : "text-slate-500"
              }`}
            />
            Estado del Stream
          </span>
          <span className="text-xs font-semibold capitalize text-slate-200">
            {streamStatus.status === "connected"
              ? "Conectado"
              : streamStatus.status === "connecting"
              ? "Conectando..."
              : streamStatus.status === "error"
              ? "Error"
              : "En espera"}
          </span>
        </div>

        {platformInfo && streamStatus.identificador && (
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${platformInfo.badge}`}
            >
              {platformInfo.label}
            </span>
            <span className="truncate text-xs text-slate-300">
              @{streamStatus.identificador}
            </span>
          </div>
        )}

        {streamStatus.error && (
          <p className="mt-2 text-xs text-rose-300">{streamStatus.error}</p>
        )}
      </div>

      {/* Acordeón secundario: Modo Simulador */}
      <div className="mt-auto rounded-xl border border-slate-800 bg-slate-950/60">
        <button
          type="button"
          onClick={() => setSimOpen((v) => !v)}
          className="flex w-full items-center justify-between px-3.5 py-3 text-left"
        >
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
            <FlaskConical className="h-4 w-4" />
            Modo Simulador (Local)
          </span>
          {simOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {simOpen && (
          <div className="space-y-3 border-t border-slate-800 px-3.5 py-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={simBusy}
                onClick={() => triggerPreset("safe")}
                className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
              >
                + Tráfico Seguro
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => triggerPreset("bot")}
                className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                <Zap className="h-3.5 w-3.5" />
                Ataque Bot (4x)
              </button>
            </div>

            <form onSubmit={handleSimulateSubmit} className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={simUser}
                  onChange={(e) => setSimUser(e.target.value)}
                  placeholder="Usuario"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
                <select
                  value={simPlatform}
                  onChange={(e) =>
                    setSimPlatform(e.target.value as "local" | "twitch" | "kick" | "youtube")
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="local">Local</option>
                  <option value="twitch">Twitch</option>
                  <option value="kick">Kick</option>
                  <option value="youtube">YouTube</option>
                </select>
              </div>

              <textarea
                rows={2}
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="Mensaje a simular..."
                className="w-full resize-none rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  Ráfaga:
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={simReps}
                    onChange={(e) => setSimReps(Math.max(1, Number(e.target.value) || 1))}
                    className="w-14 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                  />
                </label>

                <button
                  type="submit"
                  disabled={simBusy}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Inyectar
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </aside>
  );
}

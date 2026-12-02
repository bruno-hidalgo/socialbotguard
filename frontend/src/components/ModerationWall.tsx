"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck, VolumeX } from "lucide-react";
import type { ChatEvent } from "@/types/chat";

interface ModerationWallProps {
  messages: ChatEvent[];
  onModerationAction: (
    username: string,
    plataforma: string,
    action: "mute" | "false_positive"
  ) => Promise<void>;
}

const PLATFORM_BADGE: Record<string, string> = {
  twitch: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  kick: "bg-lime-500/20 text-lime-300 border-lime-500/40",
  youtube: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  local: "bg-sky-500/20 text-sky-300 border-sky-500/40",
};

export function ModerationWall({ messages, onModerationAction }: ModerationWallProps) {
  const [filter, setFilter] = useState<"all" | "bots" | "safe">("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const filtered = messages.filter((msg) => {
    if (filter === "bots") return msg.es_bot;
    if (filter === "safe") return !msg.es_bot;
    return true;
  });

  const handleAction = async (
    msg: ChatEvent,
    action: "mute" | "false_positive"
  ) => {
    const key = `${msg.id}-${action}`;
    setBusyKey(key);
    try {
      await onModerationAction(msg.username, msg.plataforma, action);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="flex h-full min-h-[520px] flex-col rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Muro de Moderación
          </h2>
          <p className="text-xs text-slate-400">
            Clasificación heurística en tiempo real (Bot ≥ 50%)
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-lg px-2.5 py-1 font-medium transition ${
              filter === "all"
                ? "bg-slate-800 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Todos ({messages.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("bots")}
            className={`rounded-lg px-2.5 py-1 font-medium transition ${
              filter === "bots"
                ? "bg-rose-500/25 text-rose-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Bots / Spam
          </button>
          <button
            type="button"
            onClick={() => setFilter("safe")}
            className={`rounded-lg px-2.5 py-1 font-medium transition ${
              filter === "safe"
                ? "bg-emerald-500/25 text-emerald-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Seguros
          </button>
        </div>
      </div>

      <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-6 text-center">
            <ShieldCheck className="mb-2 h-9 w-9 text-slate-600" />
            <p className="text-sm font-medium text-slate-300">
              Esperando mensajes del stream o simulador
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Conecta un enlace de Twitch, Kick o YouTube Live, o usa el Modo Simulador en la
              izquierda para inyectar mensajes locales.
            </p>
          </div>
        ) : (
          filtered.map((msg) => {
            const isBot = msg.es_bot;
            const badgeStyle =
              PLATFORM_BADGE[msg.plataforma.toLowerCase()] ||
              "bg-slate-700/40 text-slate-300 border-slate-600";
            const hora = new Date(msg.timestamp * 1000).toLocaleTimeString("es-ES", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });

            return (
              <article
                key={msg.id}
                className={`rounded-xl border p-3.5 transition ${
                  isBot
                    ? "animate-bot-pulse border-rose-500/80 bg-rose-950/35"
                    : "border-emerald-500/35 bg-emerald-950/20"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isBot ? (
                      <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                    <span className="text-sm font-semibold text-slate-100">
                      @{msg.username}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${badgeStyle}`}
                    >
                      {msg.plataforma}
                    </span>
                    {msg.estado_usuario !== "activo" && (
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                        {msg.estado_usuario === "silenciado"
                          ? "Silenciado"
                          : "Falso Positivo"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">{hora}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        isBot
                          ? "bg-rose-500/25 text-rose-300"
                          : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      Riesgo {msg.riesgo}%
                    </span>
                  </div>
                </div>

                <p className="mt-2 break-words text-sm text-slate-200">{msg.texto}</p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {msg.motivos.length > 0 ? (
                      msg.motivos.map((motivo, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 rounded-md bg-slate-950/80 px-2 py-0.5 text-[11px] text-slate-300"
                        >
                          {isBot && <AlertTriangle className="h-3 w-3 text-rose-400" />}
                          {motivo}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-emerald-300/80">
                        Sin patrones sospechosos
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `${msg.id}-mute`}
                      onClick={() => handleAction(msg, "mute")}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/30 disabled:opacity-50"
                    >
                      <VolumeX className="h-3.5 w-3.5" />
                      Silenciar
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `${msg.id}-false_positive`}
                      onClick={() => handleAction(msg, "false_positive")}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/30 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Falso Positivo
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

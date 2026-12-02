"use client";

import { useState } from "react";
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  ShieldCheckIcon,
  SpeakerXMarkIcon,
} from "@heroicons/react/24/outline";
import type { ChatEvent } from "@/types/chat";

interface ModerationWallProps {
  messages: ChatEvent[];
  onModerationAction: (
    username: string,
    plataforma: string,
    action: "mute" | "false_positive"
  ) => Promise<void>;
}

export function ModerationWall({
  messages,
  onModerationAction,
}: ModerationWallProps) {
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
    <section className="flex h-full min-h-[520px] flex-col rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            Muro de Moderación
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Umbral de detección: riesgo igual o mayor a 50%
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-950">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              filter === "all"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Todos ({messages.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("bots")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              filter === "bots"
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Bots
          </button>
          <button
            type="button"
            onClick={() => setFilter("safe")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              filter === "safe"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Seguros
          </button>
        </div>
      </div>

      <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50/50 p-6 text-center dark:border-zinc-800 dark:bg-zinc-950/40">
            <ShieldCheckIcon className="mb-2 h-8 w-8 text-zinc-400 dark:text-zinc-600" />
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Sin mensajes en pantalla
            </p>
            <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
              Conecta un enlace en el panel izquierdo o envía mensajes con el
              simulador local.
            </p>
          </div>
        ) : (
          filtered.map((msg) => {
            const isBot = msg.es_bot;
            const hora = new Date(msg.timestamp * 1000).toLocaleTimeString(
              "es-ES",
              {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              }
            );

            return (
              <article
                key={msg.id}
                className={`rounded-lg border p-3.5 transition ${
                  isBot
                    ? "animate-bot-pulse border-rose-500 bg-rose-50/70 dark:bg-rose-950/20"
                    : "border-emerald-300 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-950/15"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isBot ? (
                      <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <CheckCircleIcon className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      @{msg.username}
                    </span>
                    <span className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
                      {msg.plataforma}
                    </span>
                    {msg.estado_usuario !== "activo" && (
                      <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {msg.estado_usuario === "silenciado"
                          ? "Silenciado"
                          : "Falso Positivo"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {hora}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums ${
                        isBot
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      }`}
                    >
                      {msg.riesgo}%
                    </span>
                  </div>
                </div>

                <p className="mt-2 break-words text-sm text-zinc-800 dark:text-zinc-200">
                  {msg.texto}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {msg.motivos.length > 0 ? (
                      msg.motivos.map((motivo, idx) => (
                        <span
                          key={idx}
                          className="rounded bg-white/80 px-2 py-0.5 text-[11px] text-zinc-600 ring-1 ring-zinc-200 dark:bg-zinc-950/70 dark:text-zinc-300 dark:ring-zinc-800"
                        >
                          {motivo}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Tráfico normal
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `${msg.id}-mute`}
                      onClick={() => handleAction(msg, "mute")}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition hover:border-rose-400 hover:text-rose-700 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-rose-500/50 dark:hover:text-rose-300"
                    >
                      <SpeakerXMarkIcon className="h-3.5 w-3.5" />
                      Silenciar
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `${msg.id}-false_positive`}
                      onClick={() => handleAction(msg, "false_positive")}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-emerald-500/50 dark:hover:text-emerald-300"
                    >
                      <CheckCircleIcon className="h-3.5 w-3.5" />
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

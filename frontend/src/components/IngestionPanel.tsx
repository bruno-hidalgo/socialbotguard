"use client";

import { useState } from "react";
import {
  BeakerIcon,
  BoltIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LinkIcon,
  PaperAirplaneIcon,
  PlayIcon,
  PlusIcon,
  ShieldExclamationIcon,
  SignalIcon,
  StopIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import type { StreamStatus, TextRule } from "@/types/chat";

interface IngestionPanelProps {
  streamStatus: StreamStatus;
  rules: TextRule[];
  onConnectStream: (url: string) => Promise<void>;
  onDisconnectStream: () => Promise<void>;
  onSimulate: (payload: {
    username: string;
    texto: string;
    plataforma: "local" | "twitch" | "kick" | "youtube";
    repeticiones: number;
    intervalo_ms: number;
  }) => Promise<void>;
  onAddRule: (tipo: "blacklist" | "whitelist", patron: string) => Promise<void>;
  onDeleteRule: (ruleId: number) => Promise<void>;
}

const PLATFORM_LABELS: Record<string, string> = {
  twitch: "Twitch",
  kick: "Kick",
  youtube: "YouTube Live",
  local: "Local",
};

export function IngestionPanel({
  streamStatus,
  rules,
  onConnectStream,
  onDisconnectStream,
  onSimulate,
  onAddRule,
  onDeleteRule,
}: IngestionPanelProps) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [simOpen, setSimOpen] = useState(true);
  const [simUser, setSimUser] = useState("spam_bot_01");
  const [simText, setSimText] = useState(
    "GANA SEGUIDORES GRATIS EN https://spam-demo.test"
  );
  const [simPlatform, setSimPlatform] = useState<
    "local" | "twitch" | "kick" | "youtube"
  >("local");
  const [simReps, setSimReps] = useState(3);
  const [simBusy, setSimBusy] = useState(false);

  const [rulesOpen, setRulesOpen] = useState(false);
  const [ruleType, setRuleType] = useState<"blacklist" | "whitelist">("blacklist");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleBusy, setRuleBusy] = useState(false);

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
      setFormError(
        err instanceof Error ? err.message : "No se pudo conectar al stream."
      );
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

  const triggerPreset = async (preset: "safe" | "bot" | "raid") => {
    setSimBusy(true);
    try {
      if (preset === "safe") {
        await onSimulate({
          username: `viewer_${Math.floor(10 + Math.random() * 89)}`,
          texto: "Buen directo, saludos desde la prueba local",
          plataforma: "local",
          repeticiones: 1,
          intervalo_ms: 0,
        });
      } else if (preset === "bot") {
        await onSimulate({
          username: "bot_flood_99",
          texto: "COMPRA BOTS BARATOS EN https://promo-spam.test",
          plataforma: "local",
          repeticiones: 4,
          intervalo_ms: 60,
        });
      } else {
        const raidText = "RECLAMA PREMIO GRATIS EN MI PERFIL";
        for (const account of ["raid_acc_01", "raid_acc_02", "raid_acc_03"]) {
          await onSimulate({
            username: account,
            texto: raidText,
            plataforma: "local",
            repeticiones: 1,
            intervalo_ms: 0,
          });
        }
      }
    } finally {
      setSimBusy(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rulePattern.trim().length < 2) return;
    setRuleBusy(true);
    try {
      await onAddRule(ruleType, rulePattern.trim());
      setRulePattern("");
    } finally {
      setRuleBusy(false);
    }
  };

  const isActive =
    streamStatus.status === "connected" || streamStatus.status === "connecting";
  const platformName = streamStatus.plataforma
    ? PLATFORM_LABELS[streamStatus.plataforma] || streamStatus.plataforma
    : null;

  return (
    <aside className="flex h-full flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
          Ingestión
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Conecta un chat público por URL
        </p>
      </div>

      <form onSubmit={handleAnalyze} className="space-y-3">
        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Enlace del Live (Twitch, Kick, YouTube)
        </label>
        <div className="relative">
          <LinkIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://twitch.tv/canal"
            className="w-full rounded-lg border border-zinc-300 bg-zinc-50 py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus:border-zinc-400"
          />
        </div>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            <PlayIcon className="h-4 w-4" />
            {loading && !isActive ? "Conectando..." : "Analizar Stream"}
          </button>

          {isActive && (
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={loading}
              className="flex items-center justify-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
            >
              <StopIcon className="h-4 w-4" />
              Detener
            </button>
          )}
        </div>

        {formError && (
          <p className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {formError}
          </p>
        )}
      </form>

      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            <SignalIcon
              className={`h-4 w-4 ${
                streamStatus.status === "connected"
                  ? "text-emerald-500"
                  : streamStatus.status === "connecting"
                  ? "text-amber-500"
                  : streamStatus.status === "error"
                  ? "text-rose-500"
                  : "text-zinc-400"
              }`}
            />
            Estado
          </span>
          <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
            {streamStatus.status === "connected"
              ? "Conectado"
              : streamStatus.status === "connecting"
              ? "Conectando..."
              : streamStatus.status === "error"
              ? "Error"
              : "Inactivo"}
          </span>
        </div>

        {platformName && streamStatus.identificador && (
          <div className="mt-2 flex items-center justify-between border-t border-zinc-200 pt-2 text-xs dark:border-zinc-800">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              {platformName}
            </span>
            <span className="truncate text-zinc-500 dark:text-zinc-400">
              @{streamStatus.identificador}
            </span>
          </div>
        )}

        {streamStatus.error && (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">
            {streamStatus.error}
          </p>
        )}
      </div>

      {/* Acordeón Modo Simulador */}
      <div className="rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
        <button
          type="button"
          onClick={() => setSimOpen((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2.5 text-left"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <BeakerIcon className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
            Modo Simulador
          </span>
          {simOpen ? (
            <ChevronUpIcon className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDownIcon className="h-4 w-4 text-zinc-400" />
          )}
        </button>

        {simOpen && (
          <div className="space-y-3 border-t border-zinc-200 px-3 py-3 dark:border-zinc-800">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={simBusy}
                onClick={() => triggerPreset("safe")}
                className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1.5 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
              >
                Seguro
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => triggerPreset("bot")}
                className="flex items-center justify-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
              >
                <BoltIcon className="h-3 w-3" />
                Bot 4x
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => triggerPreset("raid")}
                className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] font-medium text-amber-700 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
              >
                Raid 3x
              </button>
            </div>

            <form onSubmit={handleSimulateSubmit} className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={simUser}
                  onChange={(e) => setSimUser(e.target.value)}
                  placeholder="Usuario"
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-400"
                />
                <select
                  value={simPlatform}
                  onChange={(e) =>
                    setSimPlatform(
                      e.target.value as "local" | "twitch" | "kick" | "youtube"
                    )
                  }
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-400"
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
                className="w-full resize-none rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-400"
              />

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Ráfaga:
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={simReps}
                    onChange={(e) =>
                      setSimReps(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-12 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>

                <button
                  type="submit"
                  disabled={simBusy}
                  className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  <PaperAirplaneIcon className="h-3.5 w-3.5" />
                  Enviar
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Acordeón Reglas de Texto (Blacklist / Whitelist) */}
      <div className="mt-auto rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
        <button
          type="button"
          onClick={() => setRulesOpen((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2.5 text-left"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <ShieldExclamationIcon className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
            Listas de Reglas ({rules.length})
          </span>
          {rulesOpen ? (
            <ChevronUpIcon className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDownIcon className="h-4 w-4 text-zinc-400" />
          )}
        </button>

        {rulesOpen && (
          <div className="space-y-2.5 border-t border-zinc-200 px-3 py-3 dark:border-zinc-800">
            <form onSubmit={handleCreateRule} className="space-y-2">
              <div className="flex gap-1.5">
                <select
                  value={ruleType}
                  onChange={(e) =>
                    setRuleType(e.target.value as "blacklist" | "whitelist")
                  }
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="blacklist">Bloquear</option>
                  <option value="whitelist">Permitir</option>
                </select>
                <input
                  type="text"
                  value={rulePattern}
                  onChange={(e) => setRulePattern(e.target.value)}
                  placeholder="Frase o dominio..."
                  className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="submit"
                  disabled={ruleBusy}
                  aria-label="Agregar regla"
                  className="rounded-md bg-zinc-900 px-2.5 py-1.5 text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>

            {rules.length === 0 ? (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Sin reglas configuradas.
              </p>
            ) : (
              <ul className="max-h-32 space-y-1 overflow-y-auto">
                {rules.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          r.tipo === "blacklist"
                            ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        }`}
                      >
                        {r.tipo === "blacklist" ? "Bloq." : "Perm."}
                      </span>
                      <span className="truncate text-zinc-700 dark:text-zinc-300">
                        {r.patron}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(r.id)}
                      aria-label="Eliminar regla"
                      className="text-zinc-400 transition hover:text-rose-500"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

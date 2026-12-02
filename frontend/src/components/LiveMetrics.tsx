"use client";

import {
  ArrowPathIcon,
  ChartBarIcon,
  ExclamationCircleIcon,
  ShieldCheckIcon,
  SpeakerXMarkIcon,
} from "@heroicons/react/24/outline";
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Metrics, TimelinePoint } from "@/types/chat";

interface LiveMetricsProps {
  metrics: Metrics;
  timeline: TimelinePoint[];
  isDark: boolean;
  onResetMetrics: () => Promise<void>;
  onModerationAction: (
    username: string,
    plataforma: string,
    action: "mute" | "false_positive" | "reset"
  ) => Promise<void>;
}

export function LiveMetrics({
  metrics,
  timeline,
  isDark,
  onResetMetrics,
  onModerationAction,
}: LiveMetricsProps) {
  const safeCount = metrics.trafico_seguro;
  const spamCount = metrics.spam_bloqueado;
  const total = metrics.total_procesados;
  const spamRate = total > 0 ? Math.round((spamCount / total) * 100) : 0;

  const salud = metrics.salud || {
    estado: "Normal",
    tasa_bots: 0,
    raid_activo: false,
    recomendacion: "Tráfico estable.",
  };
  const topUsers = metrics.top_reincidentes || [];

  const healthBadgeClass =
    salud.estado === "Bajo Ataque"
      ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300"
      : salud.estado === "Sospechoso"
      ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/25 dark:text-amber-300"
      : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/20 dark:text-emerald-300";

  const pieData =
    total > 0
      ? [
          { name: "Seguro", value: safeCount, color: "#10b981" },
          { name: "Spam", value: spamCount, color: "#f43f5e" },
        ]
      : [
          {
            name: "Sin tráfico",
            value: 1,
            color: isDark ? "#27272a" : "#e4e4e7",
          },
        ];

  const tooltipStyle = {
    backgroundColor: isDark ? "#18181b" : "#ffffff",
    borderColor: isDark ? "#27272a" : "#e4e4e7",
    borderRadius: "0.5rem",
    fontSize: "12px",
    color: isDark ? "#f4f4f5" : "#18181b",
  };

  return (
    <aside className="flex h-full flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            Métricas y Decisiones
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Estado del chat en tiempo real
          </p>
        </div>

        <button
          type="button"
          onClick={onResetMetrics}
          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
        >
          <ArrowPathIcon className="h-3.5 w-3.5" />
          Reiniciar
        </button>
      </div>

      {/* Salud del Chat y Recomendación */}
      <div className={`rounded-lg border p-3 ${healthBadgeClass}`}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider">
            Salud del Chat
          </span>
          <span className="text-xs font-bold">
            {salud.estado} ({salud.tasa_bots}%)
          </span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed opacity-90">
          {salud.recomendacion}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <ChartBarIcon className="mx-auto h-4 w-4 text-zinc-500 dark:text-zinc-400" />
          <span className="mt-1 block text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {total}
          </span>
          <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
            Total
          </span>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <ShieldCheckIcon className="mx-auto h-4 w-4 text-emerald-500" />
          <span className="mt-1 block text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {safeCount}
          </span>
          <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
            Seguros
          </span>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <ExclamationCircleIcon className="mx-auto h-4 w-4 text-rose-500" />
          <span className="mt-1 block text-base font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {spamCount}
          </span>
          <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
            Bots ({spamRate}%)
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Proporción
        </h3>
        <div className="h-32 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={36}
                outerRadius={54}
                paddingAngle={total > 0 ? 3 : 0}
                stroke="none"
              >
                {pieData.map((entry, idx) => (
                  <Cell key={idx} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Actividad
        </h3>
        <div className="h-24 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeline}>
              <XAxis
                dataKey="label"
                tick={{ fontSize: 9, fill: isDark ? "#71717a" : "#a1a1aa" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                width={20}
                tick={{ fontSize: 9, fill: isDark ? "#71717a" : "#a1a1aa" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip contentStyle={tooltipStyle} />
              <Area
                type="monotone"
                dataKey="seguros"
                name="Seguros"
                stroke="#10b981"
                fill="#10b981"
                fillOpacity={0.15}
                strokeWidth={1.75}
              />
              <Area
                type="monotone"
                dataKey="bots"
                name="Bots"
                stroke="#f43f5e"
                fill="#f43f5e"
                fillOpacity={0.18}
                strokeWidth={1.75}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Top Reincidentes */}
      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Top Reincidentes
        </h3>
        {topUsers.length === 0 ? (
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Sin reincidentes registrados.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {topUsers.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-white px-2 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="min-w-0">
                  <span className="block truncate font-medium text-zinc-800 dark:text-zinc-200">
                    @{u.username}
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    {u.plataforma} · {u.total_alertas} alertas · riesgo{" "}
                    {u.riesgo_acumulado}
                  </span>
                </div>
                {u.estado !== "silenciado" ? (
                  <button
                    type="button"
                    onClick={() =>
                      onModerationAction(u.username, u.plataforma, "mute")
                    }
                    title="Silenciar cuenta"
                    className="rounded border border-zinc-300 px-1.5 py-1 text-[10px] font-medium text-zinc-700 hover:border-rose-400 hover:text-rose-600 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    <SpeakerXMarkIcon className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:text-rose-300">
                    Silenc.
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

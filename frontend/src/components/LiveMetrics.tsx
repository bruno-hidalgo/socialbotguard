"use client";

import {
  ArrowPathIcon,
  ChartBarIcon,
  ExclamationCircleIcon,
  ShieldCheckIcon,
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
}

export function LiveMetrics({
  metrics,
  timeline,
  isDark,
  onResetMetrics,
}: LiveMetricsProps) {
  const safeCount = metrics.trafico_seguro;
  const spamCount = metrics.spam_bloqueado;
  const total = metrics.total_procesados;
  const spamRate = total > 0 ? Math.round((spamCount / total) * 100) : 0;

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
    <aside className="flex h-full flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            Métricas
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Resumen en tiempo real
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

      <div className="grid grid-cols-1 gap-2">
        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center gap-2">
            <ChartBarIcon className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
              Procesados
            </span>
          </div>
          <span className="text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {total}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="h-4 w-4 text-emerald-500" />
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
              Seguro
            </span>
          </div>
          <span className="text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {safeCount}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center gap-2">
            <ExclamationCircleIcon className="h-4 w-4 text-rose-500" />
            <div>
              <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Spam bloqueado
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {spamRate}% del total
              </span>
            </div>
          </div>
          <span className="text-lg font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {spamCount}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Proporción
        </h3>
        <div className="h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={42}
                outerRadius={62}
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
        <div className="flex justify-center gap-4 text-xs text-zinc-600 dark:text-zinc-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Seguro
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Spam
          </span>
        </div>
      </div>

      <div className="flex-1 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Actividad
        </h3>
        <div className="h-32 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeline}>
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: isDark ? "#71717a" : "#a1a1aa" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                width={22}
                tick={{ fontSize: 10, fill: isDark ? "#71717a" : "#a1a1aa" }}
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
    </aside>
  );
}

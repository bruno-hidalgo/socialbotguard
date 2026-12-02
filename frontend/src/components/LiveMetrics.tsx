"use client";

import { Activity, RotateCcw, ShieldAlert, ShieldCheck } from "lucide-react";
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
  onResetMetrics: () => Promise<void>;
}

export function LiveMetrics({ metrics, timeline, onResetMetrics }: LiveMetricsProps) {
  const safeCount = metrics.trafico_seguro;
  const spamCount = metrics.spam_bloqueado;
  const total = metrics.total_procesados;
  const spamRate = total > 0 ? Math.round((spamCount / total) * 100) : 0;

  const pieData =
    total > 0
      ? [
          { name: "Tráfico Seguro", value: safeCount, color: "#10b981" },
          { name: "Spam / Bots", value: spamCount, color: "#f43f5e" },
        ]
      : [{ name: "Sin tráfico", value: 1, color: "#334155" }];

  return (
    <aside className="flex h-full flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl backdrop-blur">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Métricas en Vivo
          </h2>
          <p className="text-xs text-slate-400">Analítica de tráfico en tiempo real</p>
        </div>

        <button
          type="button"
          onClick={onResetMetrics}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-700"
          title="Reiniciar contadores de sesión"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reiniciar
        </button>
      </div>

      {/* Contadores */}
      <div className="grid grid-cols-1 gap-2.5">
        <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex items-center gap-2.5">
            <Activity className="h-5 w-5 text-sky-400" />
            <span className="text-xs font-medium text-slate-300">Total procesados</span>
          </div>
          <span className="text-xl font-bold tabular-nums text-white">{total}</span>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <span className="text-xs font-medium text-emerald-200">Tráfico Seguro</span>
          </div>
          <span className="text-xl font-bold tabular-nums text-emerald-300">
            {safeCount}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-950/20 p-3">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-5 w-5 text-rose-400" />
            <div>
              <span className="block text-xs font-medium text-rose-200">
                Spam bloqueado
              </span>
              <span className="text-[11px] text-rose-300/75">{spamRate}% del total</span>
            </div>
          </div>
          <span className="text-xl font-bold tabular-nums text-rose-300">
            {spamCount}
          </span>
        </div>
      </div>

      {/* Gráfico de proporción Spam vs Seguro */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-300">
          Proporción Spam vs. Seguro
        </h3>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={45}
                outerRadius={68}
                paddingAngle={total > 0 ? 4 : 0}
                stroke="none"
              >
                {pieData.map((entry, idx) => (
                  <Cell key={idx} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "0.75rem",
                  fontSize: "12px",
                  color: "#f8fafc",
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="flex justify-center gap-4 text-xs text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Seguro
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Spam / Bot
          </span>
        </div>
      </div>

      {/* Tendencia en tiempo real */}
      <div className="flex-1 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          Pulso de Mensajes
        </h3>
        <div className="h-36 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeline}>
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                width={24}
                tick={{ fontSize: 10, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "0.75rem",
                  fontSize: "12px",
                }}
              />
              <Area
                type="monotone"
                dataKey="seguros"
                name="Seguros"
                stroke="#10b981"
                fill="#10b981"
                fillOpacity={0.2}
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="bots"
                name="Bots"
                stroke="#f43f5e"
                fill="#f43f5e"
                fillOpacity={0.25}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </aside>
  );
}

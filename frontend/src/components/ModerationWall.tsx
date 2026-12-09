"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownTrayIcon,
  ArrowUturnLeftIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
  FunnelIcon,
  MagnifyingGlassIcon,
  NoSymbolIcon,
  ShieldCheckIcon,
  SpeakerXMarkIcon,
} from "@heroicons/react/24/outline";
import type { AlertRecord, ChatEvent, TopUser } from "@/types/chat";

interface ModerationWallProps {
  apiBase: string;
  messages: ChatEvent[];
  onModerationAction: (
    username: string,
    plataforma: string,
    action: "mute" | "false_positive" | "reset"
  ) => Promise<void>;
  onBatchModeration: (
    targets: Array<{ username: string; plataforma: string }>,
    action: "mute" | "false_positive" | "reset"
  ) => Promise<void>;
  onAddRule: (tipo: "blacklist" | "whitelist", patron: string) => Promise<void>;
}

type ViewTab = "all" | "bots" | "repeated_bots" | "safe" | "audit";
type AuditSubTab = "alerts" | "users";
type SortOrder = "recent" | "risk_desc" | "most_repeated";

type BotPatternGroup = {
  key: string;
  sampleText: string;
  count: number;
  maxRisk: number;
  lastTimestamp: number;
  platforms: string[];
  targets: Array<{ username: string; plataforma: string }>;
  allMuted: boolean;
};

function getNormalizedKey(msg: ChatEvent): string {
  return (msg.texto_normalizado || msg.texto).trim().toLowerCase();
}

export function ModerationWall({
  apiBase,
  messages,
  onModerationAction,
  onBatchModeration,
  onAddRule,
}: ModerationWallProps) {
  const [tab, setTab] = useState<ViewTab>("all");
  const [auditTab, setAuditTab] = useState<AuditSubTab>("alerts");
  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOrder>("recent");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [alertsHistory, setAlertsHistory] = useState<AlertRecord[]>([]);
  const [moderatedUsers, setModeratedUsers] = useState<TopUser[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadAuditData = useCallback(async () => {
    setAuditLoading(true);
    try {
      const [alertsRes, usersRes] = await Promise.all([
        fetch(`${apiBase}/api/alerts?limit=200`),
        fetch(`${apiBase}/api/users?limit=150`),
      ]);
      if (alertsRes.ok) {
        const aData = await alertsRes.json();
        setAlertsHistory(aData.alerts || []);
      }
      if (usersRes.ok) {
        const uData = await usersRes.json();
        setModeratedUsers(uData.users || []);
      }
    } finally {
      setAuditLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    if (tab === "audit") {
      loadAuditData();
    }
  }, [tab, loadAuditData, messages.length]);

  const repetitionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const msg of messages) {
      const k = getNormalizedKey(msg);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }, [messages]);

  const botPatternGroups = useMemo<BotPatternGroup[]>(() => {
    const groups = new Map<
      string,
      {
        sampleText: string;
        count: number;
        maxRisk: number;
        lastTimestamp: number;
        platforms: Set<string>;
        targetsMap: Map<string, { username: string; plataforma: string }>;
        mutedCount: number;
      }
    >();

    const query = search.trim().toLowerCase();

    for (const msg of messages) {
      if (!msg.es_bot) continue;
      if (platformFilter !== "all" && msg.plataforma.toLowerCase() !== platformFilter) {
        continue;
      }
      if (
        query &&
        !msg.texto.toLowerCase().includes(query) &&
        !msg.username.toLowerCase().includes(query)
      ) {
        continue;
      }

      const key = getNormalizedKey(msg);
      const existing = groups.get(key);
      const targetKey = `${msg.plataforma.toLowerCase()}::${msg.username.toLowerCase()}`;

      if (!existing) {
        const targetsMap = new Map<string, { username: string; plataforma: string }>();
        targetsMap.set(targetKey, {
          username: msg.username,
          plataforma: msg.plataforma,
        });
        groups.set(key, {
          sampleText: msg.texto,
          count: 1,
          maxRisk: msg.riesgo,
          lastTimestamp: msg.timestamp,
          platforms: new Set([msg.plataforma]),
          targetsMap,
          mutedCount: msg.estado_usuario === "silenciado" ? 1 : 0,
        });
      } else {
        existing.count += 1;
        existing.maxRisk = Math.max(existing.maxRisk, msg.riesgo);
        if (msg.timestamp > existing.lastTimestamp) {
          existing.lastTimestamp = msg.timestamp;
          existing.sampleText = msg.texto;
        }
        existing.platforms.add(msg.plataforma);
        existing.targetsMap.set(targetKey, {
          username: msg.username,
          plataforma: msg.plataforma,
        });
        if (msg.estado_usuario === "silenciado") {
          existing.mutedCount += 1;
        }
      }
    }

    return Array.from(groups.entries())
      .filter(([, g]) => g.count >= 2)
      .map(([key, g]) => ({
        key,
        sampleText: g.sampleText,
        count: g.count,
        maxRisk: g.maxRisk,
        lastTimestamp: g.lastTimestamp,
        platforms: Array.from(g.platforms),
        targets: Array.from(g.targetsMap.values()),
        allMuted: g.mutedCount === g.count,
      }))
      .sort((a, b) => b.count - a.count || b.maxRisk - a.maxRisk);
  }, [messages, platformFilter, search]);

  const filteredMessages = useMemo(() => {
    const query = search.trim().toLowerCase();

    const list = messages.filter((msg) => {
      if (tab === "bots" && !msg.es_bot) return false;
      if (tab === "safe" && msg.es_bot) return false;
      if (platformFilter !== "all" && msg.plataforma.toLowerCase() !== platformFilter) {
        return false;
      }
      if (
        query &&
        !msg.texto.toLowerCase().includes(query) &&
        !msg.username.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === "risk_desc") {
      return [...list].sort((a, b) => b.riesgo - a.riesgo || b.timestamp - a.timestamp);
    }
    if (sortBy === "most_repeated") {
      return [...list].sort((a, b) => {
        const diff =
          (repetitionCounts.get(getNormalizedKey(b)) || 1) -
          (repetitionCounts.get(getNormalizedKey(a)) || 1);
        return diff !== 0 ? diff : b.riesgo - a.riesgo;
      });
    }
    return list;
  }, [messages, tab, platformFilter, search, sortBy, repetitionCounts]);

  const filteredAuditAlerts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return alertsHistory.filter((a) => {
      if (platformFilter !== "all" && a.plataforma.toLowerCase() !== platformFilter) {
        return false;
      }
      if (
        query &&
        !a.texto_evidencia.toLowerCase().includes(query) &&
        !a.username.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [alertsHistory, platformFilter, search]);

  const filteredAuditUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return moderatedUsers.filter((u) => {
      if (platformFilter !== "all" && u.plataforma.toLowerCase() !== platformFilter) {
        return false;
      }
      if (query && !u.username.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [moderatedUsers, platformFilter, search]);

  const totalItems =
    tab === "repeated_bots"
      ? botPatternGroups.length
      : tab === "audit"
      ? auditTab === "alerts"
        ? filteredAuditAlerts.length
        : filteredAuditUsers.length
      : filteredMessages.length;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  const pagedMessages = filteredMessages.slice(startIndex, endIndex);
  const pagedGroups = botPatternGroups.slice(startIndex, endIndex);
  const pagedAlerts = filteredAuditAlerts.slice(startIndex, endIndex);
  const pagedUsers = filteredAuditUsers.slice(startIndex, endIndex);

  const botTotalCount = useMemo(
    () => messages.filter((m) => m.es_bot).length,
    [messages]
  );
  const safeTotalCount = messages.length - botTotalCount;

  const handleTabChange = (nextTab: ViewTab) => {
    setTab(nextTab);
    setCurrentPage(1);
    if (nextTab === "bots" && sortBy === "recent") {
      setSortBy("most_repeated");
    }
  };

  const handleAction = async (
    idKey: string,
    username: string,
    plataforma: string,
    action: "mute" | "false_positive" | "reset"
  ) => {
    const key = `${idKey}-${action}`;
    setBusyKey(key);
    try {
      await onModerationAction(username, plataforma, action);
      if (tab === "audit") await loadAuditData();
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchMute = async (group: BotPatternGroup) => {
    const key = `batch-${group.key}`;
    setBusyKey(key);
    try {
      await onBatchModeration(group.targets, "mute");
    } finally {
      setBusyKey(null);
    }
  };

  const handleBlockPattern = async (group: BotPatternGroup) => {
    const key = `rule-${group.key}`;
    setBusyKey(key);
    try {
      await onAddRule("blacklist", group.sampleText.slice(0, 100));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="flex h-full min-h-[540px] flex-col rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      {/* Cabecera y pestañas */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            Muro de Moderación
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Análisis, patrones repetidos y auditoría
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-950">
          <button
            type="button"
            onClick={() => handleTabChange("all")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              tab === "all"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Todos ({messages.length})
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("bots")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              tab === "bots"
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Bots ({botTotalCount})
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("repeated_bots")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              tab === "repeated_bots"
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Repetidos ({botPatternGroups.length})
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("safe")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              tab === "safe"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Seguros ({safeTotalCount})
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("audit")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              tab === "audit"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Auditoría
          </button>
        </div>
      </div>

      {/* Sub-barra de filtros / exportación */}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div className="relative min-w-[160px] flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Filtrar por usuario o texto..."
            className="w-full rounded-md border border-zinc-300 bg-zinc-50 py-1.5 pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-400"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <FunnelIcon className="h-3.5 w-3.5 text-zinc-400" />
          <select
            value={platformFilter}
            onChange={(e) => {
              setPlatformFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 text-xs text-zinc-800 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">Todas</option>
            <option value="twitch">Twitch</option>
            <option value="kick">Kick</option>
            <option value="youtube">YouTube</option>
            <option value="local">Local</option>
          </select>
        </div>

        {tab !== "repeated_bots" && tab !== "audit" && (
          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as SortOrder);
              setCurrentPage(1);
            }}
            className="rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 text-xs text-zinc-800 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="recent">Más recientes</option>
            <option value="most_repeated">Más repetidos</option>
            <option value="risk_desc">Mayor riesgo</option>
          </select>
        )}

        {tab === "audit" && (
          <div className="flex items-center gap-1.5">
            <select
              value={auditTab}
              onChange={(e) => {
                setAuditTab(e.target.value as AuditSubTab);
                setCurrentPage(1);
              }}
              className="rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 text-xs text-zinc-800 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
            >
              <option value="alerts">Alertas guardadas</option>
              <option value="users">Cuentas registradas</option>
            </select>

            <a
              href={`${apiBase}/api/export/alerts?format=csv`}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <ArrowDownTrayIcon className="h-3.5 w-3.5" />
              CSV
            </a>
            <a
              href={`${apiBase}/api/export/alerts?format=json`}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              JSON
            </a>
          </div>
        )}

        <select
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setCurrentPage(1);
          }}
          className="rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 text-xs text-zinc-800 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
        >
          <option value={10}>10 / pág</option>
          <option value={20}>20 / pág</option>
          <option value={50}>50 / pág</option>
        </select>
      </div>

      {/* Lista paginada */}
      <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {tab === "audit" && auditLoading && totalItems === 0 ? (
          <div className="flex h-48 items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
            Cargando historial...
          </div>
        ) : totalItems === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50/50 p-6 text-center dark:border-zinc-800 dark:bg-zinc-950/40">
            <ShieldCheckIcon className="mb-2 h-8 w-8 text-zinc-400 dark:text-zinc-600" />
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Sin resultados para los filtros actuales
            </p>
            <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
              Conecta un stream, inyecta tráfico desde el simulador o ajusta los
              filtros de búsqueda.
            </p>
          </div>
        ) : tab === "repeated_bots" ? (
          pagedGroups.map((group) => (
            <article
              key={group.key}
              className="rounded-lg border border-amber-300 bg-amber-50/50 p-3.5 dark:border-amber-500/30 dark:bg-amber-950/15"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                    {group.count} repeticiones
                  </span>
                  <span className="rounded-md bg-zinc-200/80 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {group.targets.length}{" "}
                    {group.targets.length === 1 ? "cuenta" : "cuentas"}
                  </span>
                  {group.platforms.map((plat) => (
                    <span
                      key={plat}
                      className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                    >
                      {plat}
                    </span>
                  ))}
                </div>

                <span className="text-xs font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                  Riesgo máx. {group.maxRisk}%
                </span>
              </div>

              <p className="mt-2 break-words text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {group.sampleText}
              </p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  Cuentas:{" "}
                  {group.targets
                    .slice(0, 5)
                    .map((t) => `@${t.username}`)
                    .join(", ")}
                  {group.targets.length > 5
                    ? ` y ${group.targets.length - 5} más`
                    : ""}
                </p>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyKey === `rule-${group.key}`}
                    onClick={() => handleBlockPattern(group)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition hover:border-amber-400 hover:text-amber-700 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    <NoSymbolIcon className="h-3.5 w-3.5" />
                    Lista negra
                  </button>

                  <button
                    type="button"
                    disabled={group.allMuted || busyKey === `batch-${group.key}`}
                    onClick={() => handleBatchMute(group)}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-500/40 dark:bg-zinc-900 dark:text-rose-300 dark:hover:bg-rose-500/15"
                  >
                    <SpeakerXMarkIcon className="h-3.5 w-3.5" />
                    {group.allMuted
                      ? "Silenciadas"
                      : `Silenciar (${group.targets.length})`}
                  </button>
                </div>
              </div>
            </article>
          ))
        ) : tab === "audit" && auditTab === "alerts" ? (
          pagedAlerts.map((alert) => (
            <article
              key={alert.id}
              className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    @{alert.username}
                  </span>
                  <span className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
                    {alert.plataforma}
                  </span>
                  <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {alert.estado_usuario}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    {new Date(alert.fecha_alerta).toLocaleString("es-ES")}
                  </span>
                  <span className="rounded bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                    {alert.nivel_riesgo}%
                  </span>
                </div>
              </div>
              <p className="mt-1.5 break-words text-xs text-zinc-800 dark:text-zinc-200">
                {alert.texto_evidencia}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                Motivo: {alert.motivo}
              </p>
            </article>
          ))
        ) : tab === "audit" && auditTab === "users" ? (
          pagedUsers.map((u) => (
            <article
              key={u.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    @{u.username}
                  </span>
                  <span className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
                    {u.plataforma}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      u.estado === "silenciado"
                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                        : u.estado === "falso_positivo"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    }`}
                  >
                    {u.estado}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Riesgo acumulado: {u.riesgo_acumulado} · Alertas: {u.total_alertas}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                {u.estado !== "silenciado" && (
                  <button
                    type="button"
                    disabled={busyKey === `user-${u.id}-mute`}
                    onClick={() =>
                      handleAction(`user-${u.id}`, u.username, u.plataforma, "mute")
                    }
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-rose-400 hover:text-rose-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    <SpeakerXMarkIcon className="h-3 w-3" />
                    Silenciar
                  </button>
                )}
                {u.estado !== "activo" && (
                  <button
                    type="button"
                    disabled={busyKey === `user-${u.id}-reset`}
                    onClick={() =>
                      handleAction(`user-${u.id}`, u.username, u.plataforma, "reset")
                    }
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <ArrowUturnLeftIcon className="h-3 w-3" />
                    Reactivar
                  </button>
                )}
              </div>
            </article>
          ))
        ) : (
          pagedMessages.map((msg) => {
            const isBot = msg.es_bot;
            const reps = repetitionCounts.get(getNormalizedKey(msg)) || 1;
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
                  <div className="flex flex-wrap items-center gap-2">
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
                    {reps > 1 && (
                      <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {reps}x repetido
                      </span>
                    )}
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
                    {msg.estado_usuario !== "activo" && (
                      <button
                        type="button"
                        disabled={busyKey === `${msg.id}-reset`}
                        onClick={() =>
                          handleAction(msg.id, msg.username, msg.plataforma, "reset")
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <ArrowUturnLeftIcon className="h-3.5 w-3.5" />
                        Reactivar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyKey === `${msg.id}-mute`}
                      onClick={() =>
                        handleAction(msg.id, msg.username, msg.plataforma, "mute")
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition hover:border-rose-400 hover:text-rose-700 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-rose-500/50 dark:hover:text-rose-300"
                    >
                      <SpeakerXMarkIcon className="h-3.5 w-3.5" />
                      Silenciar
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `${msg.id}-false_positive`}
                      onClick={() =>
                        handleAction(
                          msg.id,
                          msg.username,
                          msg.plataforma,
                          "false_positive"
                        )
                      }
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

      {/* Paginación */}
      {totalItems > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800">
          <span className="text-zinc-500 dark:text-zinc-400">
            Mostrando {startIndex + 1}–{endIndex} de {totalItems}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              <ChevronLeftIcon className="h-3.5 w-3.5" />
              Anterior
            </button>

            <span className="px-2 tabular-nums text-zinc-600 dark:text-zinc-400">
              {safePage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              Siguiente
              <ChevronRightIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

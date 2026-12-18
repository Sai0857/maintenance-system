import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Flame,
  Printer,
  RefreshCw,
  Star,
  TrendingUp,
} from "lucide-react";
import { api } from "../api";
import { printDocument } from "../printDocument";
import type { AnalyticsOverview, Category, Department } from "../types";
import { PRIORITY_META } from "../utils";

interface AnalyticsViewProps {
  departments: Department[];
  categories: Category[];
}

export function AnalyticsView({ departments, categories }: AnalyticsViewProps) {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [departmentId, setDepartmentId] = useState<number>(0);
  const [categoryId, setCategoryId] = useState<number>(0);
  const [days, setDays] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [printing, setPrinting] = useState(false);
  const report = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    setData(null);
    api.analyticsOverview({
      department_id: departmentId || undefined,
      category_id: categoryId || undefined,
      days: days || undefined,
    }).then((result) => {
      if (active) setData(result);
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : "Couldn’t load the report.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [departmentId, categoryId, days]);

  const handlePrint = async () => {
    if (!report.current || !data || loading || printing) return;
    setPrinting(true);
    setExportMessage(null);
    const department = departments.find((item) => item.id === departmentId)?.name ?? "All Departments";
    const category = categories.find((item) => item.id === categoryId)?.name ?? "All Categories";
    const period = days ? `Last ${days} Days` : "All Time";
    try {
      await printDocument("ECMMS Analytics & Reports", report.current, `${department} · ${category} · ${period}`);
    } catch (error) {
      setExportMessage({ text: error instanceof Error ? error.message : "Couldn’t print the report.", error: true });
    } finally {
      setPrinting(false);
    }
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    setExportMessage(null);
    setExporting(format);
    try {
      const location = await api.downloadReport(format, {
        department_id: departmentId || undefined,
        category_id: categoryId || undefined,
        days: days || undefined,
      });
      if (location === "downloads" || location === "file") {
        setExportMessage({
          text: location === "downloads" ? "Report saved to Downloads." : "Report saved.",
          error: false,
        });
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setExportMessage({
        text: error instanceof Error ? error.message : "Couldn’t save the report. Try again.",
        error: true,
      });
    } finally {
      setExporting(null);
    }
  };

  const kpis = data?.kpis;
  const maxTrend = Math.max(
    1,
    ...(data?.daily_trend.map((d) => Math.max(d.submitted, d.resolved)) || [1])
  );
  const maxCategory = Math.max(1, ...(data?.by_category.map((c) => c.count) || [1]));

  return (
    <div className="space-y-6">
      {/* Filter & Export Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs no-print">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <select
            aria-label="Report department"
            value={departmentId}
            onChange={(e) => setDepartmentId(Number(e.target.value))}
            className="min-h-11 w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium @min-[36rem]:w-auto"
          >
            <option value={0}>All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Report category"
            value={categoryId}
            onChange={(e) => setCategoryId(Number(e.target.value))}
            className="min-h-11 w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium @min-[36rem]:w-auto"
          >
            <option value={0}>All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Report date range"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="min-h-11 w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium @min-[36rem]:w-auto"
          >
            <option value={0}>All Time</option>
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport("csv")}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting === "csv" ? "Exporting..." : "Export CSV"}
          </button>
          <button
            type="button"
            onClick={() => handleExport("xlsx")}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {exporting === "xlsx" ? "Exporting..." : "Export Excel"}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={loading || !data || printing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" />
            {printing ? "Preparing…" : "Print"}
          </button>
        </div>
        {exportMessage && (
          <p role={exportMessage.error ? "alert" : "status"} className={`w-full text-sm ${exportMessage.error ? "text-rose-700" : "text-emerald-700"}`}>
            {exportMessage.text}
          </p>
        )}
      </div>

      {loadError && <p role="alert" className="text-sm text-rose-700">{loadError}</p>}
      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500">Calculating KPI metrics...</div>
      ) : (
        data &&
        kpis && (
          <div ref={report} className="space-y-6">
            {/* Section 16 KPI Grid */}
            <div className="grid grid-cols-2 @min-[56rem]:grid-cols-4 gap-3.5">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  Total Complaints
                  <BarChart3 className="h-4 w-4 text-blue-600" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-slate-900">
                  {kpis.total_complaints}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {kpis.open_complaints} open · {kpis.closed_complaints + (kpis.resolved_complaints ?? 0)} completed ·{" "}
                  {kpis.rejected_complaints} rejected
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  SLA Overdue Rate
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-rose-600">
                    {kpis.overdue_count}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">
                    ({kpis.overdue_pct}%)
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {kpis.escalated_count} escalated to management
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  Avg Cycle Times
                  <Clock className="h-4 w-4 text-indigo-600" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-slate-900">
                  {kpis.avg_resolve_hours !== null && kpis.avg_resolve_hours !== undefined
                    ? `${kpis.avg_resolve_hours}h`
                    : "—"}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Verify: {kpis.avg_verify_hours ?? "—"}h · Accept:{" "}
                  {kpis.avg_accept_hours ?? "—"}h
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  CSAT &amp; Reopen Rate
                  <Star className="h-4 w-4 text-amber-500" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-slate-900">
                    {kpis.avg_satisfaction_rating ? `${kpis.avg_satisfaction_rating}★` : "—"}
                  </span>
                  <span className="text-xs text-slate-500">
                    ({kpis.feedback_count} {kpis.feedback_count === 1 ? "review" : "reviews"})
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                  <RefreshCw className="h-3 w-3" />
                  Reopen rate: {kpis.reopened_rate_pct}% ({kpis.reopened_count})
                </div>
              </div>
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 @min-[56rem]:grid-cols-12 gap-5">
              {/* 14-day Trend Bar Chart */}
              <div className="min-w-0 @min-[56rem]:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs @min-[36rem]:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-blue-600" />
                      14-Day Submission vs. Resolution Trend
                    </h3>
                    <p className="text-xs text-slate-500">Daily intake compared with resolved volume</p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-medium">
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
                      Submitted
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-xs bg-teal-500" />
                      Resolved
                    </span>
                  </div>
                </div>

                <div className="flex h-36 items-end gap-0.5 pt-4 @min-[36rem]:gap-1.5">
                  {data.daily_trend.map((d) => {
                    const subH = Math.round((d.submitted / maxTrend) * 100);
                    const resH = Math.round((d.resolved / maxTrend) * 100);
                    return (
                      <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center">
                        <div className="flex h-32 w-full items-end justify-center gap-0.5">
                          <div
                            title={`${d.date}: ${d.submitted} submitted`}
                            style={{ height: `${Math.max(subH, d.submitted ? 10 : 3)}%` }}
                            className={`w-2.5 rounded-t-sm transition-all ${
                              d.submitted ? "bg-blue-600" : "bg-slate-100"
                            }`}
                          />
                          <div
                            title={`${d.date}: ${d.resolved} resolved`}
                            style={{ height: `${Math.max(resH, d.resolved ? 10 : 3)}%` }}
                            className={`w-2.5 rounded-t-sm transition-all ${
                              d.resolved ? "bg-teal-500" : "bg-slate-100"
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[10px] text-slate-500">
                  <span>{data.daily_trend[0]?.date.slice(5)}</span>
                  <span>{data.daily_trend[data.daily_trend.length - 1]?.date.slice(5)}</span>
                </div>
              </div>

              {/* Category Breakdown */}
              <div className="@min-[56rem]:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 mb-1">Volume &amp; Resolution by Category</h3>
                <p className="text-xs text-slate-500 mb-4">
                  Average resolution time &amp; open backlog per domain
                </p>
                <div className="space-y-3">
                  {data.by_category.map((cat) => (
                    <div key={cat.category} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">{cat.category}</span>
                        <span className="text-slate-500 font-mono">
                          {cat.count} total ·{" "}
                          {cat.avg_resolve_hours !== null && cat.avg_resolve_hours !== undefined
                            ? `${cat.avg_resolve_hours}h avg`
                            : "—"}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${Math.round((cat.count / maxCategory) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Department & Priority Breakdown */}
            <div className="grid grid-cols-1 @min-[56rem]:grid-cols-12 gap-5">
              <div className="@min-[56rem]:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 mb-3">
                  Resolution Performance by Priority
                </h3>
                <div className="space-y-2.5">
                  {data.by_priority.map((row) => {
                    const meta = PRIORITY_META[row.priority];
                    return (
                      <div
                        key={row.priority}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: meta.barColor }}
                          />
                          <span className="font-semibold text-slate-800">{meta.label}</span>
                        </div>
                        <div className="flex items-center gap-4 font-mono">
                          <span className="text-slate-600">{row.count} tickets</span>
                          <span className="font-semibold text-slate-900">
                            {row.avg_resolve_hours !== null && row.avg_resolve_hours !== undefined
                              ? `${row.avg_resolve_hours}h avg`
                              : "—"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <h4 className="mt-5 mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Department Queue Breakdown
                </h4>
                <div className="space-y-2">
                  {data.by_department.map((dept) => (
                    <div
                      key={dept.department}
                      className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 last:border-none"
                    >
                      <span className="font-medium text-slate-800">{dept.department}</span>
                      <span className="font-mono text-slate-500">
                        {dept.total} total ·{" "}
                        <span className="text-blue-600 font-semibold">{dept.open} open</span> ·{" "}
                        <span className={dept.overdue ? "text-rose-600 font-semibold" : ""}>
                          {dept.overdue} overdue
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Technician Leaderboard */}
              <div className="min-w-0 @min-[56rem]:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 mb-1">
                  Technical Support Workload &amp; SLA Leaderboard
                </h3>
                <p className="text-xs text-slate-500 mb-3">
                  Active assignments, resolved output, turnaround, and employee satisfaction
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 uppercase text-[10px]">
                        <th className="py-2 pr-3">Technician</th>
                        <th className="py-2 px-2">Team</th>
                        <th className="py-2 px-2 text-right">Active</th>
                        <th className="py-2 px-2 text-right">Resolved</th>
                        <th className="py-2 px-2 text-right">Avg Time</th>
                        <th className="py-2 pl-2 text-right">Rating</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.technician_leaderboard.map((t) => (
                        <tr key={t.employee_id}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-slate-900">{t.full_name}</div>
                            <div className="font-mono text-[10px] text-slate-400">
                              {t.employee_id}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-slate-600">{t.team_name}</td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-blue-700">
                            {t.active_tasks}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-teal-700">
                            {t.resolved_tasks}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-600">
                            {t.avg_resolve_hours ? `${t.avg_resolve_hours}h` : "—"}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-semibold text-amber-600">
                            {t.avg_rating ? `${t.avg_rating}★` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Predictive Maintenance / Repeat Asset & Location Hotspots */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Flame className="h-4 w-4 text-orange-500" />
                    Equipment &amp; Location Hotspots (Preventive Maintenance Insights)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Assets and locations generating complaints for proactive maintenance planning
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 @min-[56rem]:grid-cols-4 gap-3">
                {data.repeat_hotspots.map((hs) => (
                  <div
                    key={hs.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 border border-slate-200">
                        {hs.category}
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {hs.count} issue{hs.count !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-900 line-clamp-1">{hs.label}</div>
                    <div className="text-slate-500">{hs.sub_location}</div>
                    <div className="pt-1 flex items-center gap-1 text-[11px]">
                      {hs.open_count > 0 ? (
                        <span className="text-amber-700 font-semibold">
                          {hs.open_count} currently open
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
                          <CheckCircle2 className="h-3 w-3" />
                          No open complaints
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}

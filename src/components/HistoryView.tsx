import { useMemo } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  Minus,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DailyReport } from '../types';
import {
  evaluateForecastOutcome,
  formatPrice,
  formatShortDate,
  formatSignedPct,
  getDirectionLabel,
  getSourceLabel,
} from '../utils/format';

interface HistoryViewProps {
  reports: DailyReport[];
  selectedReportId: string | null;
  onSelectAndOpen: (id: string) => void;
}

export function HistoryView({
  reports,
  selectedReportId,
  onSelectAndOpen,
}: HistoryViewProps) {

  // Map each report to the chronologically next trading day's report for forecast verification
  const nextReportMap = useMemo(() => {
    const ordered = [...reports].sort((a, b) => a.reportDate.localeCompare(b.reportDate));
    const map = new Map<string, DailyReport | undefined>();
    for (let i = 0; i < ordered.length; i += 1) {
      const current = ordered[i];
      const nextDiffDate = ordered.slice(i + 1).find((r) => r.reportDate > current.reportDate);
      map.set(current.id, nextDiffDate);
    }
    return map;
  }, [reports]);

  const recentReports = useMemo(() => reports.slice(0, 30), [reports]);

  const stats = useMemo(() => {
    const count = recentReports.length;
    const avgSpread =
      count > 0
        ? recentReports.reduce((sum, r) => sum + r.spread, 0) / count
        : 0;

    let verified = 0;
    let hits = 0;
    for (const r of recentReports) {
      const outcome = evaluateForecastOutcome(r, nextReportMap.get(r.id));
      if (outcome.status !== 'pending') {
        verified += 1;
        if (outcome.status === 'hit') hits += 1;
      }
    }

    return {
      count,
      avgSpread,
      verified,
      hits,
      hitRate: verified > 0 ? Math.round((hits / verified) * 100) : null,
    };
  }, [recentReports, nextReportMap]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Archiwum raportów
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Ostatnie 30 raportów z bota oraz weryfikacja trafności prognoz WTI względem kolejnej sesji.
          </p>
        </div>
      </header>

      {/* Summary metrics strip */}
      <section
        aria-label="Podsumowanie statystyk archiwum"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4"
      >
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#141921]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Zapisane raporty</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {stats.count}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#141921]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Średni spread Brent–WTI</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {stats.count > 0 ? formatPrice(stats.avgSpread) : '—'}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#141921]">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Trafność prognoz WTI (kolejna sesja)
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {stats.hitRate !== null ? `${stats.hitRate}%` : '—'}
            {stats.verified > 0 && (
              <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                ({stats.hits}/{stats.verified})
              </span>
            )}
          </p>
        </div>
      </section>

      {/* Archive tap list */}
      <section
        aria-label="Lista historycznych raportów"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-[#141921]"
      >
        {recentReports.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Brak zapisanych raportów w archiwum.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Kolejne raporty z bota oil-quant-rag-engine pojawią się tutaj automatycznie.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {recentReports.map((report) => {
              const outcome = evaluateForecastOutcome(report, nextReportMap.get(report.id));
              const isSelected = report.id === selectedReportId;

              return (
                <li
                  key={report.id}
                  className={`flex min-h-[72px] w-full flex-col gap-2 px-4 py-3 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:hover:bg-slate-800/40 ${
                    isSelected ? 'bg-slate-50/80 dark:bg-slate-800/30' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectAndOpen(report.id)}
                    className="flex min-w-0 flex-1 flex-col gap-3 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:flex-row sm:items-center sm:justify-between dark:focus-visible:outline-slate-100"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {formatShortDate(report.reportDate)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getSourceLabel(report.source)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          {report.forecast.direction === 'up' ? (
                            <TrendingUp className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          ) : report.forecast.direction === 'down' ? (
                            <TrendingDown className="h-3.5 w-3.5 text-rose-700 dark:text-rose-400" aria-hidden="true" />
                          ) : (
                            <Minus className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          )}
                          <span>Prognoza: {getDirectionLabel(report.forecast.direction)}</span>
                        </span>
                      </div>

                      <p className="truncate font-display text-sm font-semibold text-slate-900 sm:text-base dark:text-white">
                        {report.headline}
                      </p>

                      {/* Forecast outcome verification */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {outcome.status === 'hit' && (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {outcome.label}
                              {outcome.actualChangePct !== undefined
                                ? ` (WTI w kolejnej sesji ${formatSignedPct(outcome.actualChangePct)})`
                                : ''}
                            </span>
                          </span>
                        )}
                        {outcome.status === 'miss' && (
                          <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-400">
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {outcome.label}
                              {outcome.actualChangePct !== undefined
                                ? ` (WTI w kolejnej sesji ${formatSignedPct(outcome.actualChangePct)})`
                                : ''}
                            </span>
                          </span>
                        )}
                        {outcome.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{outcome.label}</span>
                          </span>
                        )}
                        {outcome.inTargetRange !== undefined && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                              outcome.inTargetRange
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                            }`}
                          >
                            {outcome.inTargetRange
                              ? 'w przedziale P10–P90'
                              : 'poza przedziałem P10–P90'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 font-mono text-xs tabular-nums sm:text-sm">
                      <div className="text-left sm:text-right">
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          Brent
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatPrice(report.brent.price)}
                        </span>
                      </div>
                      <div className="text-left sm:text-right">
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          WTI
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatPrice(report.wti.price)}
                        </span>
                      </div>
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

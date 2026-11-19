import { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  Minus,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DailyReport, ReportSource } from '../types';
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
  onDeleteReport: (id: string) => Promise<void>;
  onClearDemo: () => Promise<void>;
}

type SourceFilter = 'all' | ReportSource;

export function HistoryView({
  reports,
  selectedReportId,
  onSelectAndOpen,
  onDeleteReport,
  onClearDemo,
}: HistoryViewProps) {
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clearingDemo, setClearingDemo] = useState(false);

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

  const filteredReports = useMemo(() => {
    if (filter === 'all') return reports;
    return reports.filter((r) => r.source === filter);
  }, [reports, filter]);

  const stats = useMemo(() => {
    const count = filteredReports.length;
    const avgSpread =
      count > 0
        ? filteredReports.reduce((sum, r) => sum + r.spread, 0) / count
        : 0;

    let verified = 0;
    let hits = 0;
    for (const r of filteredReports) {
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
  }, [filteredReports, nextReportMap]);

  const hasDemoReports = reports.some((r) => r.source === 'demo');

  const handleDelete = async (event: React.MouseEvent, id: string) => {
    event.stopPropagation();
    setDeletingId(id);
    try {
      await onDeleteReport(id);
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearDemo = async () => {
    setClearingDemo(true);
    try {
      await onClearDemo();
    } finally {
      setClearingDemo(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Archiwum raportów
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Historia codziennych briefingów oraz weryfikacja trafności prognoz względem kolejnej sesji.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
            {(
              [
                { id: 'all', label: 'Wszystkie' },
                { id: 'telegram-bot', label: 'Bot Telegram' },
                { id: 'gemini-live', label: 'Gemini Live' },
              ] as Array<{ id: SourceFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {hasDemoReports && (
            <button
              type="button"
              onClick={handleClearDemo}
              disabled={clearingDemo}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-800 dark:bg-[#141921] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {clearingDemo ? 'Usuwanie...' : 'Usuń przykładowe'}
            </button>
          )}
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
            Trafność prognoz (kolejna sesja)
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
        {filteredReports.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Brak raportów w wybranym filtrze.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Wyślij raport przez webhook ze swojego bota lub zmień filtr źródła powyżej.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredReports.map((report) => {
              const outcome = evaluateForecastOutcome(report, nextReportMap.get(report.id));
              const isSelected = report.id === selectedReportId;

              return (
                <li key={report.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectAndOpen(report.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectAndOpen(report.id);
                      }
                    }}
                    className={`flex min-h-[72px] w-full cursor-pointer flex-col gap-3 px-4 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-slate-900 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:hover:bg-slate-800/40 ${
                      isSelected ? 'bg-slate-50/80 dark:bg-slate-800/30' : ''
                    }`}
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
                      <div className="flex items-center gap-2 text-xs">
                        {outcome.status === 'hit' && (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {outcome.label}
                              {outcome.actualChangePct !== undefined
                                ? ` (następna sesja ${formatSignedPct(outcome.actualChangePct)})`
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
                                ? ` (następna sesja ${formatSignedPct(outcome.actualChangePct)})`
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
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 sm:justify-end">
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
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, report.id)}
                          disabled={deletingId === report.id}
                          aria-label={`Usuń raport z ${report.reportDate}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-slate-900 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

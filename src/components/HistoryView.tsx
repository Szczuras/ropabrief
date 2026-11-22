import { useMemo } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  Minus,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { BacktestSummary, DailyReport } from '../types';
import {
  buildWtiPriceCalendar,
  evaluateForecastAgainstCalendar,
  formatDayChip,
  formatPrice,
  formatShortDate,
  formatSignedPct,
  getDirectionLabel,
  getSourceLabel,
} from '../utils/format';

interface HistoryViewProps {
  reports: DailyReport[];
  backtest?: BacktestSummary | null;
  selectedReportId: string | null;
  onSelectAndOpen: (id: string) => void;
}

export function HistoryView({
  reports,
  backtest,
  selectedReportId,
  onSelectAndOpen,
}: HistoryViewProps) {
  const priceCalendar = useMemo(() => buildWtiPriceCalendar(reports), [reports]);
  const recentReports = useMemo(() => reports.slice(0, 30), [reports]);

  const outcomesById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateForecastAgainstCalendar>>();
    for (const r of recentReports) {
      map.set(r.id, evaluateForecastAgainstCalendar(r, priceCalendar));
    }
    return map;
  }, [recentReports, priceCalendar]);

  const stats = useMemo(() => {
    const count = recentReports.length;
    const avgSpread =
      count > 0
        ? recentReports.reduce((sum, r) => sum + r.spread, 0) / count
        : 0;

    let verified = 0;
    let hits = 0;
    let fullHorizonVerified = 0;
    let inRangeCount = 0;
    let rangeEvaluated = 0;

    for (const r of recentReports) {
      const outcome = outcomesById.get(r.id);
      if (outcome && outcome.status !== 'pending') {
        verified += 1;
        if (outcome.status === 'hit') hits += 1;
        if (outcome.evaluationType === 'horizon') fullHorizonVerified += 1;
        if (outcome.inTargetRange !== undefined) {
          rangeEvaluated += 1;
          if (outcome.inTargetRange) inRangeCount += 1;
        }
      }
    }

    return {
      count,
      avgSpread,
      verified,
      hits,
      fullHorizonVerified,
      hitRate: verified > 0 ? Math.round((hits / verified) * 100) : null,
      rangeCoveragePct:
        rangeEvaluated > 0 ? Math.round((inRangeCount / rangeEvaluated) * 100) : null,
      rangeEvaluated,
    };
  }, [recentReports, outcomesById]);

  const formatMiniDate = (isoDate?: string) => {
    if (!isoDate) return '';
    const chip = formatDayChip(isoDate);
    return `${chip.day} ${chip.month}`;
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Archiwum i kalibracja modelu
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Ostatnie 30 raportów na żywo oraz weryfikacja trafności i pokrycia przedziałów WTI.
          </p>
        </div>
      </header>

      {/* Live Out-of-Sample Summary Strip */}
      <section aria-label="Podsumowanie statystyk na żywo" className="space-y-2">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#141921]">
            <p className="text-xs text-slate-500 dark:text-slate-400">Zapisane raporty (na żywo)</p>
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
              Trafność WTI na żywo
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {stats.hitRate !== null ? `${stats.hitRate}%` : '—'}
              {stats.verified > 0 && (
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                  ({stats.hits}/{stats.verified}
                  {stats.verified < 5 ? ' · próba wstępna' : ''})
                </span>
              )}
            </p>
          </div>
        </div>
        <p className="px-1 text-xs text-slate-500 dark:text-slate-400">
          Weryfikacja na żywo porównuje kierunek WTI po pełnych 5 sesjach (T+5), a dla najnowszych raportów pokazuje odczyt wstępny (T+1…T+4). Sygnał neutralny uznawany jest za trafiony przy |Δ| ≤ 0,8%.
        </p>
      </section>

      {/* Historical Purged Walk-Forward Validation Strip (strictly separated from live results) */}
      {backtest && backtest.horizons.length > 0 && (
        <section
          aria-label="Walidacja historyczna Purged Walk-Forward"
          className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#141921]"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-slate-700 dark:text-slate-300"
                aria-hidden="true"
              />
              <h2 className="font-display text-sm font-semibold text-slate-900 sm:text-base dark:text-white">
                Walidacja historyczna (Purged Walk-Forward · 5 lat)
              </h2>
            </div>
            {backtest.asOf && (
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                Stan na {formatShortDate(backtest.asOf)}
              </span>
            )}
          </div>

          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Test kroczący out-of-sample bez lookahead bias
            {backtest.trainWindowDays ? ` · okno uczące ${backtest.trainWindowDays} sesji` : ''}
            {backtest.purgeDays ? ` · purge ≥${backtest.purgeDays} dni` : ''}
            {backtest.txCostBps !== undefined ? ` · koszt ${backtest.txCostBps} bps` : ''}.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {backtest.horizons.map((h) => (
              <div
                key={h.horizonDays}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs font-semibold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                    Horyzont {h.horizonLabel} (WTI)
                  </span>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    n = {h.numPredictions} prognoz
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-3 font-mono tabular-nums">
                  <div>
                    <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Trafność kierunku
                    </span>
                    <span className="text-base font-semibold text-slate-900 dark:text-white">
                      {h.directionalAccuracyPct.toFixed(1)}%
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Pokrycie P10–P90
                    </span>
                    <span className="text-base font-semibold text-slate-900 dark:text-white">
                      {h.coverage80Pct.toFixed(1)}%
                    </span>
                    <span className="ml-1 font-sans text-[10px] text-slate-500 dark:text-slate-400">
                      (cel 80%)
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Pinball loss
                    </span>
                    <span className="text-base font-semibold text-slate-900 dark:text-white">
                      {h.meanPinballLoss.toFixed(4)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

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
              Kolejne dzienne raporty modelu Oil Quant pojawią się tutaj automatycznie.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {recentReports.map((report) => {
              const outcome = outcomesById.get(report.id) ?? {
                status: 'pending' as const,
                label: 'Oczekuje na kolejne sesje',
              };
              const isSelected = report.id === selectedReportId;
              const horizonBadge =
                outcome.evaluationType === 'horizon'
                  ? `T+${outcome.sessionsElapsed ?? 5}`
                  : outcome.evaluationType === 'interim'
                    ? `T+${outcome.sessionsElapsed ?? 1} wstępna`
                    : null;

              return (
                <li
                  key={report.id}
                  className={
                    isSelected
                      ? 'border-l-2 border-l-slate-900 bg-slate-50/90 dark:border-l-white dark:bg-slate-800/40'
                      : 'border-l-2 border-l-transparent'
                  }
                >
                  <button
                    type="button"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => onSelectAndOpen(report.id)}
                    className="flex min-h-[76px] w-full flex-col gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-900 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:hover:bg-slate-800/40 dark:focus-visible:outline-slate-100"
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
                                ? ` (WTI ${formatSignedPct(outcome.actualChangePct)}${outcome.evaluatedDate ? ` do ${formatMiniDate(outcome.evaluatedDate)}` : ''})`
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
                                ? ` (WTI ${formatSignedPct(outcome.actualChangePct)}${outcome.evaluatedDate ? ` do ${formatMiniDate(outcome.evaluatedDate)}` : ''})`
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
                        {horizonBadge && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {horizonBadge}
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

                    <div className="flex shrink-0 items-center justify-between gap-4 font-mono text-xs tabular-nums sm:min-w-[230px] sm:justify-end sm:text-sm">
                      <div className="flex items-center gap-4">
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
                        <div className="text-left sm:text-right">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                            Spread
                          </span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {formatPrice(report.spread)}
                          </span>
                        </div>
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

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ExternalLink,
  Link2,
  Maximize2,
  Minus,
  Printer,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  ChartPoint,
  DailyReport,
  ForecastDirection,
  NewsImpact,
  QuantHorizonForecast,
} from '../types';
import {
  formatDayChip,
  formatPrice,
  formatSessionAndSync,
  formatShortDate,
  formatSignedPct,
  formatSignedUsd,
  getDirectionLabel,
  getImpactLabel,
  getSourceLabel,
  toSafeExternalUrl,
  toSafeImageUrl,
} from '../utils/format';
import { ChartLightbox } from './ChartLightbox';
import { TrendChart } from './TrendChart';

interface BriefingViewProps {
  reports: DailyReport[];
  selectedReport: DailyReport;
  onSelectReport: (id: string) => void;
}

function DirectionBadge({ direction }: { direction: ForecastDirection }) {
  if (direction === 'up') {
    return (
      <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-emerald-700 dark:text-emerald-400">
        <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Kierunek: {getDirectionLabel(direction)}</span>
      </span>
    );
  }
  if (direction === 'down') {
    return (
      <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-rose-700 dark:text-rose-400">
        <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Kierunek: {getDirectionLabel(direction)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-slate-700 dark:text-slate-300">
      <Minus className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Kierunek: {getDirectionLabel(direction)}</span>
    </span>
  );
}

function ImpactIndicator({ impact }: { impact: NewsImpact }) {
  if (impact === 'bullish') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{getImpactLabel(impact)}</span>
      </span>
    );
  }
  if (impact === 'bearish') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400">
        <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{getImpactLabel(impact)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
      <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{getImpactLabel(impact)}</span>
    </span>
  );
}

function signedValueClass(val: number): string {
  if (val > 0) return 'text-emerald-700 dark:text-emerald-400';
  if (val < 0) return 'text-rose-700 dark:text-rose-400';
  return 'text-slate-600 dark:text-slate-400';
}

function renderStyledCommentaryText(text: string) {
  const match = text.match(/^([^:]{3,42}:)\s+(.+)$/);
  if (!match) return text;
  return (
    <>
      <strong className="font-semibold text-slate-900 dark:text-slate-100">{match[1]}</strong>{' '}
      {match[2]}
    </>
  );
}

function HorizonForecastCard({
  horizon,
  spotWti,
}: {
  horizon: QuantHorizonForecast;
  spotWti: number;
}) {
  const isUp = horizon.pUp >= 0.5;
  const probPct = Math.round((isUp ? horizon.pUp : 1 - horizon.pUp) * 100);
  const probLabel =
    horizon.direction === 'neutral'
      ? `Neutralny (${probPct}% ${isUp ? 'wzr.' : 'spad.'})`
      : `${probPct}% szans na ${isUp ? 'wzrost' : 'spadek'}`;
  const movePct = spotWti > 0 ? ((horizon.p50 - spotWti) / spotWti) * 100 : 0;

  const badgeClass =
    horizon.direction === 'up'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
      : horizon.direction === 'down'
        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

  const barFillClass =
    horizon.direction === 'up'
      ? 'bg-emerald-500/25 dark:bg-emerald-400/25'
      : horizon.direction === 'down'
        ? 'bg-rose-500/25 dark:bg-rose-400/25'
        : 'bg-slate-400/25 dark:bg-slate-500/30';

  const p50DotClass =
    horizon.direction === 'up'
      ? 'bg-emerald-600 dark:bg-emerald-400'
      : horizon.direction === 'down'
        ? 'bg-rose-600 dark:bg-rose-400'
        : 'bg-slate-700 dark:bg-slate-300';

  const hasRange = horizon.p90 > horizon.p10;
  const spanMin = hasRange ? Math.min(horizon.p10, spotWti) : horizon.p50;
  const spanMax = hasRange ? Math.max(horizon.p90, spotWti) : horizon.p50;
  const totalSpan = Math.max(0.01, spanMax - spanMin);
  const clampPct = (val: number) => Math.max(0, Math.min(100, ((val - spanMin) / totalSpan) * 100));
  const clampMarkerPct = (val: number) => Math.max(2, Math.min(98, clampPct(val)));

  const p10Pct = clampPct(horizon.p10);
  const p90Pct = clampPct(horizon.p90);
  const p50Pct = clampMarkerPct(horizon.p50);
  const spotPct = clampMarkerPct(spotWti);

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-display text-xs font-semibold tracking-wide text-slate-700 uppercase dark:text-slate-300">
          Horyzont {horizon.horizonLabel}
        </span>
        <span className={`rounded-lg px-2 py-0.5 text-xs font-medium ${badgeClass}`}>
          {probLabel}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">Cel WTI:</span>
          <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatPrice(horizon.p50)}
          </span>
        </div>
        <span className={`font-mono text-xs font-medium tabular-nums ${signedValueClass(movePct)}`}>
          {formatSignedPct(movePct)} wobec spot
        </span>
      </div>

      {hasRange && (
        <div className="mt-3 space-y-1.5">
          <div className="relative h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800">
            <div className="absolute inset-0 overflow-hidden rounded-full">
              <div
                className={`absolute top-0 bottom-0 rounded-full ${barFillClass}`}
                style={{
                  left: `${p10Pct}%`,
                  width: `${Math.max(4, p90Pct - p10Pct)}%`,
                }}
              />
            </div>
            <span
              title={`Spot WTI: ${formatPrice(spotWti)}`}
              className="absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-600 dark:bg-slate-300"
              style={{ left: `${spotPct}%` }}
            />
            <span
              title={`Mediana (P50): ${formatPrice(horizon.p50)}`}
              className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-slate-900 ${p50DotClass}`}
              style={{ left: `${p50Pct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            <span>P10: {formatPrice(horizon.p10)}</span>
            <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
              | Spot · ● Cel P50
            </span>
            <span>P90: {formatPrice(horizon.p90)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function BriefingView({
  reports,
  selectedReport,
  onSelectReport,
}: BriefingViewProps) {
  const [chartMode, setChartMode] = useState<'prices' | 'spread' | 'bot'>('prices');
  const [imgErrorId, setImgErrorId] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setCopiedLink(false);
  }, [selectedReport.id]);

  const handleCopyPermalink = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?raport=${encodeURIComponent(
      selectedReport.reportDate
    )}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const safeChartImageUrl = useMemo(
    () => toSafeImageUrl(selectedReport.chart.imageUrl),
    [selectedReport.chart.imageUrl]
  );
  const hasBotImage = Boolean(safeChartImageUrl) && imgErrorId !== selectedReport.id;

  const displayedDateReports = useMemo(() => {
    const slice = reports.slice(0, 14);
    if (slice.some((r) => r.id === selectedReport.id)) {
      return slice;
    }
    return [...slice, selectedReport];
  }, [reports, selectedReport]);

  const { sessionLabel, syncLabel } = useMemo(
    () => formatSessionAndSync(selectedReport.reportDate, selectedReport.createdAt),
    [selectedReport.reportDate, selectedReport.createdAt]
  );

  const primaryHorizon = selectedReport.forecast.horizons?.[0] ?? null;

  // Build chronological multi-day series from 30-day bot series + stored briefings
  const historySeries = useMemo<ChartPoint[]>(() => {
    const datedPoints = new Map<string, ChartPoint>();

    const selectedDated = (selectedReport.chart.series ?? []).filter((pt) => Boolean(pt.date));
    if (selectedDated.length >= 2) {
      for (const pt of selectedDated) {
        if (pt.date) datedPoints.set(pt.date, pt);
      }
    } else {
      const donorWithDatedSeries = reports.find((r) =>
        (r.chart.series ?? []).some((pt) => Boolean(pt.date))
      );
      if (donorWithDatedSeries?.chart.series) {
        for (const pt of donorWithDatedSeries.chart.series) {
          if (pt.date && pt.date <= selectedReport.reportDate) {
            datedPoints.set(pt.date, pt);
          }
        }
      }
    }

    for (const r of reports) {
      if (datedPoints.size > 0 && r.reportDate > selectedReport.reportDate) continue;
      if (!datedPoints.has(r.reportDate)) {
        const chip = formatDayChip(r.reportDate);
        datedPoints.set(r.reportDate, {
          date: r.reportDate,
          label: `${chip.day} ${chip.month}`,
          brent: r.brent.price,
          wti: r.wti.price,
        });
      }
    }

    if (datedPoints.size >= 2) {
      return Array.from(datedPoints.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, pt]) => pt);
    }

    return selectedReport.chart.series ?? [];
  }, [reports, selectedReport]);

  const commentaryBlocks = useMemo(() => {
    const seen = new Set<string>();
    return selectedReport.aiCommentary
      .split(/\n+/)
      .map((line) => line.replace(/^([•\-*]\s*)?\[[^\]]+\]\s*/g, '$1').trim())
      .filter((line) => {
        if (!line) return false;
        const norm = line.replace(/^[•\-*]\s*/, '').toLowerCase();
        if (seen.has(norm)) return false;
        seen.add(norm);
        return true;
      });
  }, [selectedReport.aiCommentary]);

  const uniqueNewsDrivers = useMemo(() => {
    const seen = new Set<string>();
    return selectedReport.forecast.newsDrivers
      .map((d) => ({
        ...d,
        title: d.title.replace(/^\[[^\]]+\]\s*/g, '').trim(),
      }))
      .filter((d) => {
        if (!d.title) return false;
        const key = d.title.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }, [selectedReport.forecast.newsDrivers]);

  const activeChartMode: 'prices' | 'spread' | 'bot' =
    chartMode === 'bot' && hasBotImage
      ? 'bot'
      : historySeries.length < 2 && hasBotImage
        ? 'bot'
        : chartMode === 'spread'
          ? 'spread'
          : 'prices';

  const getVolRegimeLabel = (ratio: number) => {
    if (ratio < 0.85) return 'spokojna';
    if (ratio > 1.15) return 'podwyższona';
    return 'stabilna';
  };

  const getRsiZoneLabel = (rsi: number) => {
    if (rsi < 30) return 'wyprzedany';
    if (rsi > 70) return 'wykupiony';
    return 'neutralny';
  };

  return (
    <div className="space-y-6">
      {/* Thumb-friendly horizontal date strip */}
      <section aria-label="Wybór dnia briefingu" className="-mx-4 px-4 sm:mx-0 sm:px-0 print:hidden">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
          {displayedDateReports.map((item) => {
            const isSelected = item.id === selectedReport.id;
            const chip = formatDayChip(item.reportDate);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectReport(item.id)}
                className={`flex min-h-[48px] shrink-0 flex-col items-center justify-center rounded-xl border px-3.5 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 dark:focus-visible:outline-slate-100 ${
                  isSelected
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#141921] dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span className="text-[11px] font-medium opacity-75">{chip.weekday}</span>
                <span className="font-mono text-sm font-semibold tabular-nums whitespace-nowrap">
                  {chip.day} {chip.month}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Editorial briefing header */}
      <header className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">{sessionLabel}</span>
            {syncLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{syncLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{getSourceLabel(selectedReport.source)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Spread Brent–WTI: {formatPrice(selectedReport.spread)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 print:hidden">
            <button
              type="button"
              onClick={() => void handleCopyPermalink()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#141921] dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Skopiowano</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kopiuj link</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#141921] dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF / Drukuj</span>
            </button>
          </div>
        </div>

        <h1 className="max-w-3xl font-display text-2xl font-bold leading-tight tracking-tight text-slate-900 sm:text-[32px] dark:text-white">
          {selectedReport.headline}
        </h1>

        {selectedReport.source === 'demo' && (
          <p className="pt-1 text-xs text-slate-600 dark:text-slate-400">
            Przeglądasz przykładowy raport. Po nadejściu pierwszego raportu z bota zostanie on zastąpiony bieżącymi danymi.
          </p>
        )}
      </header>

      {/* Main responsive 2-column grid (stacked mobile, 7/5 desktop) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Quotes + Mobile Verdict Strip + Chart + Commentary */}
        <div className="space-y-6 lg:col-span-7">
          {/* Brent & WTI quote cards */}
          <section aria-label="Notowania ropy Brent i WTI" className="grid grid-cols-2 gap-3 sm:gap-4">
            {[
              { key: 'brent', label: 'Brent Crude', sub: 'ICE · USD/bbl', data: selectedReport.brent },
              { key: 'wti', label: 'WTI Crude', sub: 'NYMEX · USD/bbl', data: selectedReport.wti },
            ].map(({ key, label, sub, data }) => {
              const isUp = data.changeUsd > 0;
              const isDown = data.changeUsd < 0;
              const deltaClass = isUp
                ? 'text-emerald-700 dark:text-emerald-400'
                : isDown
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-600 dark:text-slate-400';

              const hasDayRange =
                data.high !== undefined &&
                data.low !== undefined &&
                data.high > data.low;
              const closeInRangePct = hasDayRange
                ? Math.max(
                    3,
                    Math.min(
                      97,
                      ((data.price - (data.low as number)) /
                        ((data.high as number) - (data.low as number))) *
                        100
                    )
                  )
                : null;

              return (
                <article
                  key={key}
                  className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#141921]"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <h2 className="font-display text-sm font-semibold text-slate-900 sm:text-base dark:text-white">
                      {label}
                    </h2>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {sub}
                    </span>
                  </div>

                  <p className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-slate-900 sm:text-[32px] dark:text-white">
                    {formatPrice(data.price)}
                  </p>

                  {data.changeUsd !== 0 || data.changePct !== 0 ? (
                    <div className={`mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs font-medium tabular-nums sm:text-sm ${deltaClass}`}>
                      <span className="inline-flex items-center gap-0.5">
                        {isUp ? (
                          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : isDown ? (
                          <ArrowDownRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {formatSignedUsd(data.changeUsd)}
                      </span>
                      <span className="opacity-80">({formatSignedPct(data.changePct)})</span>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Brak danych 1D
                    </p>
                  )}

                  {data.high !== undefined && data.low !== undefined && (
                    <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
                      <p className="font-mono text-[11px] tabular-nums text-slate-500 sm:text-xs dark:text-slate-400">
                        Zakres: {formatPrice(data.low)} – {formatPrice(data.high)}
                      </p>
                      {closeInRangePct !== null && (
                        <div
                          className="relative mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800"
                          title={`Zamknięcie ${formatPrice(data.price)} w zakresie sesji`}
                        >
                          <span
                            className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-800 ring-2 ring-white dark:bg-slate-200 dark:ring-[#141921]"
                            style={{ left: `${closeInRangePct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </section>

          {/* Mobile Executive Verdict Strip (surfaces quant call above the fold on <lg screens) */}
          <section
            aria-label="Skrót prognozy Oil Quant"
            className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 lg:hidden print:hidden dark:border-slate-800 dark:bg-[#141921]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Oil Quant {primaryHorizon ? `(${primaryHorizon.horizonLabel})` : ''}
                </span>
                <DirectionBadge direction={selectedReport.forecast.direction} />
              </div>

              {primaryHorizon ? (
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono text-xs tabular-nums">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Cel WTI {formatPrice(primaryHorizon.p50)}
                  </span>
                  {primaryHorizon.p90 > primaryHorizon.p10 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      P10–P90: {formatPrice(primaryHorizon.p10)}–{formatPrice(primaryHorizon.p90)}
                    </span>
                  )}
                </div>
              ) : selectedReport.forecast.targetRange ? (
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                  {selectedReport.forecast.targetRange}
                </span>
              ) : null}
            </div>
          </section>

          {/* Chart section (Unified 3-mode switcher: Interactive Prices+Forecast, Spread, Model PNG) */}
          <section
            aria-label="Wykres cen ropy"
            className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#141921]"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
                  Wykres notowań
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeChartMode === 'bot'
                    ? selectedReport.chart.caption || 'Wykres kwantylowy wygenerowany przez model Oil Quant'
                    : activeChartMode === 'spread'
                      ? 'Różnica kursów ICE Brent minus NYMEX WTI (USD / bbl)'
                      : historySeries.length >= 10
                        ? 'Ostatnie sesje Brent i WTI (USD / bbl) oraz prognoza kwantylowa WTI'
                        : 'Porównanie zamknięć Brent i WTI z archiwum raportów'}
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Tryb wykresu"
                className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 print:hidden dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeChartMode === 'prices'}
                  onClick={() => setChartMode('prices')}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
                    activeChartMode === 'prices'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Notowania
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeChartMode === 'spread'}
                  onClick={() => setChartMode('spread')}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
                    activeChartMode === 'spread'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Spread
                </button>
                {hasBotImage && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeChartMode === 'bot'}
                    onClick={() => setChartMode('bot')}
                    className={`min-h-[34px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
                      activeChartMode === 'bot'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    PNG modelu
                  </button>
                )}
              </div>
            </div>

            {activeChartMode === 'bot' && safeChartImageUrl ? (
              <div className="group relative overflow-hidden rounded-xl border border-slate-200/80 bg-[#0B0F17] dark:border-slate-800">
                <img
                  src={safeChartImageUrl}
                  alt={selectedReport.chart.caption || `Wykres z raportu ${selectedReport.reportDate}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setImgErrorId(selectedReport.id)}
                  onClick={() => setLightboxOpen(true)}
                  className="w-full cursor-zoom-in object-contain"
                />
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Powiększ wykres"
                  className="absolute right-2.5 bottom-2.5 flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 text-xs font-medium text-slate-800 shadow-sm backdrop-blur-xs transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 print:hidden dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Powiększ</span>
                </button>
              </div>
            ) : historySeries.length >= 2 ? (
              <TrendChart
                mode={activeChartMode === 'spread' ? 'spread' : 'prices'}
                points={historySeries}
                horizons={selectedReport.forecast.horizons}
                spotWti={selectedReport.wti.price}
                reportDate={selectedReport.reportDate}
                subtitle="Przesuń palcem, najedź myszą lub użyj strzałek, aby odczytać dokładne notowania i przedziały P10–P90."
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 px-4 py-12 text-center dark:border-slate-800">
                <BarChart3 className="h-6 w-6 text-slate-400" aria-hidden="true" />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Wykres interaktywny pojawi się po zapisaniu co najmniej 2 sesji rynkowych.
                </p>
              </div>
            )}
          </section>

          {/* Report Commentary */}
          <section
            aria-label="Podsumowanie raportu"
            className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#141921]"
          >
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
                Podsumowanie raportu
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Analiza sesji
              </span>
            </div>

            <div className="space-y-3 text-[15px] leading-[1.68] text-slate-700 dark:text-slate-300">
              {commentaryBlocks.map((block, index) => {
                const isBullet = block.startsWith('•') || block.startsWith('- ') || block.startsWith('* ');
                const cleanText = isBullet ? block.replace(/^[•\-*]\s*/, '') : block;

                if (isBullet) {
                  return (
                    <div key={index} className="flex items-start gap-2.5">
                      <span
                        className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400 dark:bg-slate-500"
                        aria-hidden="true"
                      />
                      <p>{renderStyledCommentaryText(cleanText)}</p>
                    </div>
                  );
                }

                return <p key={index}>{renderStyledCommentaryText(cleanText)}</p>;
              })}
            </div>

            {selectedReport.groundingSources && selectedReport.groundingSources.length > 0 && (
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Źródła rynkowe wykorzystane w analizie
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                  {selectedReport.groundingSources.slice(0, 5).map((src) => {
                    const safeUri = toSafeExternalUrl(src.uri);
                    if (!safeUri) {
                      return (
                        <span key={src.title} className="max-w-[220px] truncate text-slate-600 dark:text-slate-400">
                          {src.title}
                        </span>
                      );
                    }
                    return (
                      <a
                        key={safeUri}
                        href={safeUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-slate-700 underline decoration-slate-300 underline-offset-3 transition-colors hover:text-slate-950 hover:decoration-slate-900 dark:text-slate-300 dark:decoration-slate-700 dark:hover:text-white"
                      >
                        <span className="max-w-[220px] truncate">{src.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right column: Quant Model Price Forecast & Market Drivers */}
        <aside className="space-y-6 lg:col-span-5">
          <section
            aria-label="Prognoza modelu Oil Quant"
            className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#141921]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
                Prognoza modelu Oil Quant
              </h2>
              <DirectionBadge direction={selectedReport.forecast.direction} />
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              LightGBM Quantile (P10/P50/P90) · 26 cech makro · RAG bez lookahead
            </p>

            {selectedReport.forecast.horizons && selectedReport.forecast.horizons.length > 0 ? (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                {selectedReport.forecast.horizons.map((h) => (
                  <HorizonForecastCard
                    key={h.horizonDays}
                    horizon={h}
                    spotWti={selectedReport.wti.price}
                  />
                ))}
              </div>
            ) : (
              <>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {selectedReport.forecast.horizon && (
                    <span>Horyzont: {selectedReport.forecast.horizon}</span>
                  )}
                  {selectedReport.forecast.confidence && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Pewność: {selectedReport.forecast.confidence}</span>
                    </>
                  )}
                </div>

                {selectedReport.forecast.targetRange && (
                  <p className="mt-3 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    Zakładany przedział: {selectedReport.forecast.targetRange}
                  </p>
                )}

                <p className="mt-3 text-[15px] leading-[1.65] text-slate-700 dark:text-slate-300">
                  {selectedReport.forecast.summary}
                </p>
              </>
            )}

            {/* Quant & Macro Context */}
            {(selectedReport.forecast.macro ||
              (selectedReport.forecast.analogs && selectedReport.forecast.analogs.length > 0)) && (
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Kontekst ilościowy i makro
                </h3>

                {selectedReport.forecast.macro && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                    {selectedReport.forecast.macro.realizedVol20dPct !== undefined && (
                      <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/40">
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          Zmienność 20D
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {selectedReport.forecast.macro.realizedVol20dPct.toFixed(1)}%
                        </span>
                        {selectedReport.forecast.macro.volRatio5to20 !== undefined && (
                          <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            5D/20D: {selectedReport.forecast.macro.volRatio5to20.toFixed(2)}× ·{' '}
                            <span className="font-sans">
                              {getVolRegimeLabel(selectedReport.forecast.macro.volRatio5to20)}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                    {selectedReport.forecast.macro.rsi14 !== undefined && (
                      <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/40">
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          RSI (14)
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {selectedReport.forecast.macro.rsi14.toFixed(1)}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                          {getRsiZoneLabel(selectedReport.forecast.macro.rsi14)}
                        </span>
                      </div>
                    )}
                    {selectedReport.forecast.macro.dxyChange5dPct !== undefined && (
                      <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/40">
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          Dolar (DXY 5D)
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${signedValueClass(
                            selectedReport.forecast.macro.dxyChange5dPct
                          )}`}
                        >
                          {formatSignedPct(selectedReport.forecast.macro.dxyChange5dPct)}
                        </span>
                      </div>
                    )}
                    {selectedReport.forecast.macro.wtiChange5dPct !== undefined && (
                      <div className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/40">
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          WTI (5 sesji)
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${signedValueClass(
                            selectedReport.forecast.macro.wtiChange5dPct
                          )}`}
                        >
                          {formatSignedPct(selectedReport.forecast.macro.wtiChange5dPct)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {selectedReport.forecast.analogs && selectedReport.forecast.analogs.length > 0 && (
                  <div className="mt-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span>Podobne historyczne sesje (RAG)</span>
                      <span className="font-mono">5D / 10D</span>
                    </div>
                    <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-800/70">
                      {selectedReport.forecast.analogs.map((analog) => (
                        <li
                          key={analog.date}
                          className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1.5 font-mono tabular-nums text-slate-700 first:pt-0.5 last:pb-0 dark:text-slate-300"
                        >
                          <div className="flex items-baseline gap-1.5">
                            <span>{formatShortDate(analog.date)}</span>
                            <span className="text-[11px] text-slate-600 dark:text-slate-400">
                              ({Math.round(analog.similarity * 100)}%)
                            </span>
                            {analog.close > 0 && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                {formatPrice(analog.close)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 text-[11px] font-medium">
                            {analog.return5dPct !== undefined && (
                              <span className={signedValueClass(analog.return5dPct)}>
                                5D {formatSignedPct(analog.return5dPct)}
                              </span>
                            )}
                            {analog.return10dPct !== undefined && (
                              <span className={signedValueClass(analog.return10dPct)}>
                                10D {formatSignedPct(analog.return10dPct)}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Key News Drivers */}
            <div className="mt-5 border-t border-slate-100 pt-5 dark:border-slate-800/80">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Kluczowe impulsy z wiadomości
              </h3>

              {uniqueNewsDrivers.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  Brak wyodrębnionych nagłówków newsów w tym raporcie.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
                  {uniqueNewsDrivers.map((driver, idx) => (
                    <li key={`${driver.title}-${idx}`} className="py-3.5 first:pt-1 last:pb-0">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ImpactIndicator impact={driver.impact} />
                          {driver.category && (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {driver.category}
                            </span>
                          )}
                          {driver.confidence !== undefined && driver.confidence > 0 && (
                            <span
                              title="Pewność klasyfikacji sentymentu"
                              className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400"
                            >
                              {Math.round(driver.confidence * 100)}%
                            </span>
                          )}
                        </div>
                        {driver.source && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {driver.source}
                          </span>
                        )}
                      </div>
                      {(() => {
                        const safeDriverUrl = toSafeExternalUrl(driver.url);
                        if (safeDriverUrl) {
                          return (
                            <a
                              href={safeDriverUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group inline-flex items-start gap-1.5 text-sm font-medium leading-snug text-slate-800 transition-colors hover:text-slate-950 dark:text-slate-200 dark:hover:text-white"
                            >
                              <span>{driver.title}</span>
                              <ExternalLink
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                                aria-hidden="true"
                              />
                            </a>
                          );
                        }
                        return (
                          <p className="text-sm font-medium leading-snug text-slate-800 dark:text-slate-200">
                            {driver.title}
                          </p>
                        );
                      })()}
                      {driver.summary && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {driver.summary}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>

      {lightboxOpen && hasBotImage && safeChartImageUrl && (
        <ChartLightbox
          imageUrl={safeChartImageUrl}
          caption={selectedReport.chart.caption}
          reportDate={selectedReport.reportDate}
          brentPrice={selectedReport.brent.price}
          wtiPrice={selectedReport.wti.price}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
}

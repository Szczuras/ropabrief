import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, TouchEvent } from 'react';
import type { ChartPoint, ForecastDirection, QuantHorizonForecast } from '../types';
import { formatDayChip, formatPrice, formatSignedPct } from '../utils/format';

interface TrendChartProps {
  mode: 'prices' | 'spread';
  points: ChartPoint[];
  horizons?: QuantHorizonForecast[];
  spotWti?: number;
  reportDate?: string;
  subtitle?: string;
}

type InteractiveTarget =
  | {
      kind: 'history';
      xCoord: number;
      label: string;
      brent: number;
      wti: number;
      spread: number;
      wtiDeltaPct?: number;
    }
  | {
      kind: 'forecast';
      xCoord: number;
      label: string;
      horizon: QuantHorizonForecast;
      spotWti: number;
    };

function getForecastAccent(direction: ForecastDirection) {
  if (direction === 'up') {
    return {
      stroke: 'stroke-emerald-600 dark:stroke-emerald-400',
      fill: 'fill-emerald-600 dark:fill-emerald-400',
      outerBand: 'fill-emerald-500/13 dark:fill-emerald-400/14',
      innerBand: 'fill-emerald-500/22 dark:fill-emerald-400/22',
      pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    };
  }
  if (direction === 'down') {
    return {
      stroke: 'stroke-rose-600 dark:stroke-rose-400',
      fill: 'fill-rose-600 dark:fill-rose-400',
      outerBand: 'fill-rose-500/13 dark:fill-rose-400/14',
      innerBand: 'fill-rose-500/22 dark:fill-rose-400/22',
      pill: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
    };
  }
  return {
    stroke: 'stroke-amber-600 dark:stroke-amber-400',
    fill: 'fill-amber-600 dark:fill-amber-400',
    outerBand: 'fill-amber-500/14 dark:fill-amber-400/15',
    innerBand: 'fill-amber-500/24 dark:fill-amber-400/24',
    pill: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  };
}

export function TrendChart({
  mode,
  points,
  horizons,
  spotWti,
  reportDate,
  subtitle,
}: TrendChartProps) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    setActiveIdx(null);
  }, [mode, reportDate]);

  const validHorizons = useMemo(
    () =>
      (horizons ?? [])
        .filter((h) => Number.isFinite(h.p50) && h.p50 > 0)
        .sort((a, b) => a.horizonDays - b.horizonDays),
    [horizons]
  );

  const anchorBadgeLabel = useMemo(() => {
    if (!reportDate) return 'Spot';
    const chip = formatDayChip(reportDate);
    return chip.day && chip.month ? `Spot · ${chip.day} ${chip.month}` : 'Spot';
  }, [reportDate]);

  const chartMath = useMemo(() => {
    if (points.length === 0) return null;
    const width = 600;
    const height = 264;
    const padLeft = 48;
    const padRight = 62;
    const padTop = 24;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const nHist = points.length;
    const lastHistIdx = nHist - 1;
    const anchorWti = spotWti ?? points[lastHistIdx].wti;
    const hasForecast = mode === 'prices' && validHorizons.length > 0;

    // Day-proportional forecast X spacing matching chart_generator.py (spot_x + horizonDays)
    const horizonCoords = hasForecast
      ? validHorizons.map((h) => ({
          horizon: h,
          xCoord: lastHistIdx + Math.max(1, h.horizonDays),
        }))
      : [];

    const xMaxCoord = hasForecast
      ? horizonCoords[horizonCoords.length - 1].xCoord
      : Math.max(1, lastHistIdx);

    const targets: InteractiveTarget[] = points.map((pt, i) => {
      const prev = i > 0 ? points[i - 1] : null;
      const wtiDeltaPct =
        prev && prev.wti > 0
          ? Number((((pt.wti - prev.wti) / prev.wti) * 100).toFixed(2))
          : undefined;
      return {
        kind: 'history',
        xCoord: i,
        label: pt.label,
        brent: pt.brent,
        wti: pt.wti,
        spread: Number((pt.brent - pt.wti).toFixed(2)),
        wtiDeltaPct,
      };
    });

    if (hasForecast) {
      for (const hc of horizonCoords) {
        targets.push({
          kind: 'forecast',
          xCoord: hc.xCoord,
          label: `+${hc.horizon.horizonLabel}`,
          horizon: hc.horizon,
          spotWti: anchorWti,
        });
      }
    }

    const xAtCoord = (coord: number) =>
      padLeft + (xMaxCoord > 0 ? (coord / xMaxCoord) * plotW : plotW / 2);

    // Y-axis bounds (explicitly includes anchorWti)
    const allVals: number[] = [];
    if (mode === 'prices') {
      allVals.push(anchorWti);
      for (const p of points) {
        allVals.push(p.brent, p.wti);
      }
      if (hasForecast) {
        for (const h of validHorizons) {
          allVals.push(h.p50);
          if (h.p90 > h.p10) allVals.push(h.p10, h.p90);
        }
      }
    } else {
      for (const p of points) {
        allVals.push(Number((p.brent - p.wti).toFixed(2)));
      }
    }

    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const pad = Math.max(0.4, (maxVal - minVal) * 0.16);
    const yMin =
      mode === 'prices' ? Math.floor((minVal - pad) * 2) / 2 : Number((minVal - pad).toFixed(1));
    const yMax =
      mode === 'prices' ? Math.ceil((maxVal + pad) * 2) / 2 : Number((maxVal + pad).toFixed(1));
    const span = Math.max(0.5, yMax - yMin);
    const yAt = (v: number) => padTop + ((yMax - v) / span) * plotH;

    const ticks = Array.from({ length: 5 }, (_, i) => {
      const value = yMin + (span * i) / 4;
      return { value, y: yAt(value) };
    });

    // Historical curves
    const brentPath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAtCoord(i).toFixed(1)} ${yAt(p.brent).toFixed(1)}`)
      .join(' ');
    const wtiPath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAtCoord(i).toFixed(1)} ${yAt(p.wti).toFixed(1)}`)
      .join(' ');
    const brentAreaPath =
      nHist > 1
        ? `${brentPath} L ${xAtCoord(lastHistIdx).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xAtCoord(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    // Spread curves
    const spreads = points.map((p) => Number((p.brent - p.wti).toFixed(2)));
    const avgSpread = spreads.reduce((sum, s) => sum + s, 0) / spreads.length;
    const spreadPath = spreads
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xAtCoord(i).toFixed(1)} ${yAt(s).toFixed(1)}`)
      .join(' ');
    const spreadAreaPath =
      nHist > 1
        ? `${spreadPath} L ${xAtCoord(lastHistIdx).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xAtCoord(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    // Layered forecast fan cone (P10-P90 outer + P25-P75 core) without degenerate zero-width pinch
    let outerFanPath = '';
    let innerFanPath = '';
    let fanUpperPath = '';
    let fanLowerPath = '';
    let p50Path = '';
    const primaryDirection: ForecastDirection = validHorizons[0]?.direction ?? 'neutral';

    if (hasForecast && horizonCoords.length > 0) {
      const p50Nodes = [
        { x: xAtCoord(lastHistIdx), y: yAt(anchorWti) },
        ...horizonCoords.map(({ horizon, xCoord }) => ({
          x: xAtCoord(xCoord),
          y: yAt(horizon.p50),
        })),
      ];
      p50Path = p50Nodes
        .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${n.y.toFixed(1)}`)
        .join(' ');

      const rangeHorizons: Array<{
        x: number;
        p10: number;
        p25: number;
        p75: number;
        p90: number;
      }> = [
        {
          x: xAtCoord(lastHistIdx),
          p10: anchorWti,
          p25: anchorWti,
          p75: anchorWti,
          p90: anchorWti,
        },
      ];
      for (const { horizon, xCoord } of horizonCoords) {
        if (horizon.p90 > horizon.p10) {
          rangeHorizons.push({
            x: xAtCoord(xCoord),
            p10: horizon.p10,
            p25: 0.5 * (horizon.p10 + horizon.p50),
            p75: 0.5 * (horizon.p50 + horizon.p90),
            p90: horizon.p90,
          });
        } else {
          break;
        }
      }

      if (rangeHorizons.length > 1) {
        fanUpperPath = rangeHorizons
          .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${yAt(n.p90).toFixed(1)}`)
          .join(' ');
        fanLowerPath = rangeHorizons
          .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${yAt(n.p10).toFixed(1)}`)
          .join(' ');
        const lowerRev = [...rangeHorizons]
          .reverse()
          .map((n) => `L ${n.x.toFixed(1)} ${yAt(n.p10).toFixed(1)}`)
          .join(' ');
        outerFanPath = `${fanUpperPath} ${lowerRev} Z`;

        const innerUpper = rangeHorizons
          .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${yAt(n.p75).toFixed(1)}`)
          .join(' ');
        const innerLowerRev = [...rangeHorizons]
          .reverse()
          .map((n) => `L ${n.x.toFixed(1)} ${yAt(n.p25).toFixed(1)}`)
          .join(' ');
        innerFanPath = `${innerUpper} ${innerLowerRev} Z`;
      }
    }

    // Voronoi hit boxes
    const hitBoxes = targets.map((t, i) => {
      const cx = xAtCoord(t.xCoord);
      const prevX = i > 0 ? xAtCoord(targets[i - 1].xCoord) : padLeft;
      const nextX =
        i < targets.length - 1 ? xAtCoord(targets[i + 1].xCoord) : padLeft + plotW;
      const left = i === 0 ? padLeft : (prevX + cx) / 2;
      const right = i === targets.length - 1 ? padLeft + plotW : (cx + nextX) / 2;
      return { left, width: Math.max(4, right - left) };
    });

    // Endpoint Y positions with collision avoidance when !hasForecast
    const rawBrentEndY = yAt(points[lastHistIdx].brent);
    const rawWtiEndY = yAt(points[lastHistIdx].wti);
    let brentTagY = rawBrentEndY + 4;
    let wtiTagY = rawWtiEndY + 4;
    if (!hasForecast && Math.abs(rawBrentEndY - rawWtiEndY) < 14) {
      if (rawBrentEndY <= rawWtiEndY) {
        brentTagY = rawBrentEndY - 3;
        wtiTagY = rawWtiEndY + 11;
      } else {
        wtiTagY = rawWtiEndY - 3;
        brentTagY = rawBrentEndY + 11;
      }
    }

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      lastHistIdx,
      anchorWti,
      hasForecast,
      horizonCoords,
      targets,
      hitBoxes,
      xAtCoord,
      yAt,
      ticks,
      brentPath,
      wtiPath,
      brentAreaPath,
      avgSpread,
      spreadPath,
      spreadAreaPath,
      outerFanPath,
      innerFanPath,
      fanUpperPath,
      fanLowerPath,
      p50Path,
      primaryDirection,
      brentTagY,
      wtiTagY,
    };
  }, [points, validHorizons, spotWti, mode]);

  const selectByClientX = useCallback(
    (clientX: number) => {
      if (!chartMath || !svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * chartMath.width;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < chartMath.targets.length; i += 1) {
        const d = Math.abs(chartMath.xAtCoord(chartMath.targets[i].xCoord) - svgX);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      setActiveIdx(bestIdx);
    },
    [chartMath]
  );

  const handleTouch = useCallback(
    (e: TouchEvent<SVGSVGElement>) => {
      if (e.touches.length > 0) {
        selectByClientX(e.touches[0].clientX);
      }
    },
    [selectByClientX]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!chartMath || chartMath.targets.length === 0) return;
      const maxIdx = chartMath.targets.length - 1;
      const curr = activeIdx ?? chartMath.lastHistIdx;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveIdx(Math.min(maxIdx, curr + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIdx(Math.max(0, curr - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveIdx(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveIdx(maxIdx);
      }
    },
    [chartMath, activeIdx]
  );

  if (!chartMath || points.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Brak punktów liczbowych do wyrysowania trendu.
      </div>
    );
  }

  const safeIdx =
    activeIdx !== null && activeIdx < chartMath.targets.length
      ? activeIdx
      : chartMath.lastHistIdx;
  const focused = chartMath.targets[safeIdx];
  const accent = getForecastAccent(chartMath.primaryDirection);
  const brentGradId = `brentFill-${uid}`;
  const spreadGradId = `spreadFill-${uid}`;

  return (
    <div className="space-y-3">
      {/* Fixed-height focused readout bar (prevents vertical layout shift during hover/scrub) */}
      <div className="flex min-h-[40px] flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-slate-600 sm:min-h-[26px] dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {focused.kind === 'history' ? (
            mode === 'prices' ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span
                    className="h-0.5 w-3.5 rounded-full bg-slate-900 dark:bg-slate-100"
                    aria-hidden="true"
                  />
                  <span className="text-slate-500 dark:text-slate-400">Brent</span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {formatPrice(focused.brent)}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span
                    className="h-0.5 w-3.5 rounded-full bg-amber-600 dark:bg-amber-400"
                    aria-hidden="true"
                  />
                  <span className="text-slate-500 dark:text-slate-400">WTI</span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {formatPrice(focused.wti)}
                  </strong>
                  {focused.wtiDeltaPct !== undefined && (
                    <span
                      className={
                        focused.wtiDeltaPct > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : focused.wtiDeltaPct < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500'
                      }
                    >
                      ({formatSignedPct(focused.wtiDeltaPct)})
                    </span>
                  )}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Spread {formatPrice(focused.spread)}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span
                    className="h-0.5 w-3.5 rounded-full bg-sky-600 dark:bg-sky-400"
                    aria-hidden="true"
                  />
                  <span className="text-slate-500 dark:text-slate-400">Spread Brent–WTI</span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {formatPrice(focused.spread)}
                  </strong>
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Śr. okresu {formatPrice(chartMath.avgSpread)}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Brent {formatPrice(focused.brent)} / WTI {formatPrice(focused.wti)}
                </span>
              </>
            )
          ) : (
            (() => {
              const fc = focused.horizon;
              const isUp = fc.pUp >= 0.5;
              const probPct = Math.round((isUp ? fc.pUp : 1 - fc.pUp) * 100);
              const movePct =
                focused.spotWti > 0 ? ((fc.p50 - focused.spotWti) / focused.spotWti) * 100 : 0;
              const fcAccent = getForecastAccent(fc.direction);
              const dirLabel =
                fc.direction === 'neutral'
                  ? `Neutralny (${probPct}% ${isUp ? 'wzr.' : 'spad.'})`
                  : `${probPct}% szans na ${isUp ? 'wzrost' : 'spadek'}`;
              return (
                <>
                  <span className={`rounded-md px-2 py-0.5 font-medium ${fcAccent.pill}`}>
                    Prognoza WTI ({fc.horizonLabel}): {dirLabel}
                  </span>
                  <span className="font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">Cel P50 </span>
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      {formatPrice(fc.p50)}
                    </strong>{' '}
                    <span className="text-slate-500 dark:text-slate-400">
                      ({formatSignedPct(movePct)})
                    </span>
                  </span>
                  {fc.p90 > fc.p10 && (
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      P10–P90: {formatPrice(fc.p10)}–{formatPrice(fc.p90)}
                    </span>
                  )}
                </>
              );
            })()
          )}
        </div>

        <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
          {focused.label}
        </span>
      </div>

      {/* Interactive SVG Plot (keyboard + touch-drag + hover enabled) */}
      <div
        tabIndex={0}
        onKeyDown={handleKeyDown}
        aria-label={
          mode === 'prices'
            ? 'Interaktywny wykres notowań Brent, WTI i prognozy Oil Quant. Użyj strzałek lewo/prawo, aby przeglądać sesje.'
            : 'Interaktywny wykres spreadu Brent–WTI. Użyj strzałek lewo/prawo, aby przeglądać sesje.'
        }
        className="relative w-full rounded-xl select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 dark:focus-visible:outline-slate-100"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${chartMath.width} ${chartMath.height}`}
          className="h-auto w-full touch-pan-y overflow-visible"
          role="img"
          aria-hidden="true"
          onMouseLeave={() => setActiveIdx(null)}
          onTouchStart={handleTouch}
          onTouchMove={handleTouch}
        >
          <defs>
            <linearGradient id={brentGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.11" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id={spreadGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0284c7" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#0284c7" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Y gridlines & price ticks */}
          {chartMath.ticks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={chartMath.padLeft}
                y1={tick.y}
                x2={chartMath.width - chartMath.padRight}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <text
                x={chartMath.padLeft - 8}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                ${tick.value.toFixed(mode === 'prices' ? 0 : 1)}
              </text>
            </g>
          ))}

          {mode === 'prices' ? (
            <>
              {chartMath.brentAreaPath && (
                <path
                  d={chartMath.brentAreaPath}
                  fill={`url(#${brentGradId})`}
                  className="text-slate-900 dark:text-slate-100"
                />
              )}

              {/* Layered forecast fan cone (P10-P90 + P25-P75 + P50 trajectory) */}
              {chartMath.hasForecast && (
                <>
                  <line
                    x1={chartMath.xAtCoord(chartMath.lastHistIdx)}
                    y1={chartMath.padTop}
                    x2={chartMath.xAtCoord(chartMath.lastHistIdx)}
                    y2={chartMath.padTop + chartMath.plotH}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={chartMath.xAtCoord(chartMath.lastHistIdx)}
                    y={chartMath.padTop - 8}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono text-[11px] font-medium dark:fill-slate-400"
                  >
                    {anchorBadgeLabel}
                  </text>

                  {chartMath.outerFanPath && (
                    <path d={chartMath.outerFanPath} className={accent.outerBand} />
                  )}
                  {chartMath.innerFanPath && (
                    <path d={chartMath.innerFanPath} className={accent.innerBand} />
                  )}
                  {chartMath.fanUpperPath && (
                    <path
                      d={chartMath.fanUpperPath}
                      fill="none"
                      className={accent.stroke}
                      strokeWidth="1"
                      strokeOpacity="0.45"
                      strokeDasharray="3 3"
                    />
                  )}
                  {chartMath.fanLowerPath && (
                    <path
                      d={chartMath.fanLowerPath}
                      fill="none"
                      className={accent.stroke}
                      strokeWidth="1"
                      strokeOpacity="0.45"
                      strokeDasharray="3 3"
                    />
                  )}
                  {chartMath.p50Path && (
                    <path
                      d={chartMath.p50Path}
                      fill="none"
                      className={accent.stroke}
                      strokeWidth="2.4"
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {chartMath.horizonCoords.map(({ horizon, xCoord }) => (
                    <circle
                      key={`fc-node-${horizon.horizonDays}`}
                      cx={chartMath.xAtCoord(xCoord)}
                      cy={chartMath.yAt(horizon.p50)}
                      r="4.2"
                      className={`${getForecastAccent(horizon.direction).fill} stroke-white dark:stroke-[#141921]`}
                      strokeWidth="2"
                    />
                  ))}
                </>
              )}

              {/* Historical Brent & WTI curves */}
              <path
                d={chartMath.brentPath}
                fill="none"
                className="stroke-slate-900 dark:stroke-slate-100"
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={chartMath.wtiPath}
                fill="none"
                className="stroke-amber-600 dark:stroke-amber-400"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Endpoint price labels */}
              <text
                x={
                  chartMath.hasForecast
                    ? chartMath.xAtCoord(chartMath.lastHistIdx) - 7
                    : chartMath.xAtCoord(chartMath.lastHistIdx) + 7
                }
                y={
                  chartMath.hasForecast
                    ? chartMath.yAt(points[chartMath.lastHistIdx].brent) - 7
                    : chartMath.brentTagY
                }
                textAnchor={chartMath.hasForecast ? 'end' : 'start'}
                className="fill-slate-900 font-mono text-[11px] font-semibold dark:fill-slate-100"
              >
                {formatPrice(points[chartMath.lastHistIdx].brent)}
              </text>
              {chartMath.hasForecast ? (
                (() => {
                  const lastHc = chartMath.horizonCoords[chartMath.horizonCoords.length - 1];
                  return (
                    <text
                      x={chartMath.xAtCoord(lastHc.xCoord) + 7}
                      y={chartMath.yAt(lastHc.horizon.p50) + 4}
                      className={`${getForecastAccent(lastHc.horizon.direction).fill} font-mono text-[11px] font-semibold`}
                    >
                      {formatPrice(lastHc.horizon.p50)}
                    </text>
                  );
                })()
              ) : (
                <text
                  x={chartMath.xAtCoord(chartMath.lastHistIdx) + 7}
                  y={chartMath.wtiTagY}
                  className="fill-amber-700 font-mono text-[11px] font-semibold dark:fill-amber-400"
                >
                  {formatPrice(points[chartMath.lastHistIdx].wti)}
                </text>
              )}

              {/* Focused vertical crosshair & active point markers */}
              <line
                x1={chartMath.xAtCoord(focused.xCoord)}
                y1={chartMath.padTop}
                x2={chartMath.xAtCoord(focused.xCoord)}
                y2={chartMath.padTop + chartMath.plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1"
              />
              {focused.kind === 'history' ? (
                <>
                  <circle
                    cx={chartMath.xAtCoord(focused.xCoord)}
                    cy={chartMath.yAt(focused.brent)}
                    r="4.5"
                    className="fill-slate-900 stroke-white dark:fill-slate-100 dark:stroke-[#141921]"
                    strokeWidth="2"
                  />
                  <circle
                    cx={chartMath.xAtCoord(focused.xCoord)}
                    cy={chartMath.yAt(focused.wti)}
                    r="4.5"
                    className="fill-amber-600 stroke-white dark:fill-amber-400 dark:stroke-[#141921]"
                    strokeWidth="2"
                  />
                </>
              ) : (
                <circle
                  cx={chartMath.xAtCoord(focused.xCoord)}
                  cy={chartMath.yAt(focused.horizon.p50)}
                  r="5.5"
                  className={`${getForecastAccent(focused.horizon.direction).fill} stroke-white dark:stroke-[#141921]`}
                  strokeWidth="2"
                />
              )}
            </>
          ) : (
            <>
              {/* Spread view */}
              {chartMath.spreadAreaPath && (
                <path d={chartMath.spreadAreaPath} fill={`url(#${spreadGradId})`} />
              )}
              <line
                x1={chartMath.padLeft}
                y1={chartMath.yAt(chartMath.avgSpread)}
                x2={chartMath.width - chartMath.padRight}
                y2={chartMath.yAt(chartMath.avgSpread)}
                className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={chartMath.width - chartMath.padRight + 6}
                y={chartMath.yAt(chartMath.avgSpread) + 4}
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                Śr. {formatPrice(chartMath.avgSpread)}
              </text>
              <path
                d={chartMath.spreadPath}
                fill="none"
                className="stroke-sky-600 dark:stroke-sky-400"
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <line
                x1={chartMath.xAtCoord(focused.xCoord)}
                y1={chartMath.padTop}
                x2={chartMath.xAtCoord(focused.xCoord)}
                y2={chartMath.padTop + chartMath.plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1"
              />
              {focused.kind === 'history' && (
                <circle
                  cx={chartMath.xAtCoord(focused.xCoord)}
                  cy={chartMath.yAt(focused.spread)}
                  r="4.8"
                  className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-[#141921]"
                  strokeWidth="2"
                />
              )}
            </>
          )}

          {/* X-axis labels */}
          {points.map((pt, i) => {
            const step = points.length > 6 ? Math.ceil(points.length / 5) : 1;
            const farFromLast = points.length - 1 - i >= Math.max(2, Math.floor(step / 2));
            const show = (i % step === 0 && farFromLast) || i === points.length - 1;
            if (!show) return null;
            return (
              <text
                key={`${pt.label}-${i}`}
                x={chartMath.xAtCoord(i)}
                y={chartMath.height - 9}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                {pt.label}
              </text>
            );
          })}
          {mode === 'prices' &&
            chartMath.horizonCoords.map(({ horizon, xCoord }) => (
              <text
                key={`fc-lbl-${horizon.horizonDays}`}
                x={chartMath.xAtCoord(xCoord)}
                y={chartMath.height - 9}
                textAnchor="middle"
                className={`${getForecastAccent(horizon.direction).fill} font-mono text-[11px] font-medium`}
              >
                +{horizon.horizonLabel}
              </text>
            ))}

          {/* Interactive hit zones */}
          {chartMath.targets.map((target, i) => {
            const box = chartMath.hitBoxes[i];
            if (!box) return null;
            return (
              <rect
                key={`hit-${target.label}-${i}`}
                x={box.left}
                y={chartMath.padTop}
                width={box.width}
                height={chartMath.plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setActiveIdx(i)}
                onClick={() => setActiveIdx(i)}
              />
            );
          })}
        </svg>
      </div>

      {subtitle && (
        <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import type { ChartPoint, ForecastDirection, QuantHorizonForecast } from '../types';
import { formatPrice, formatSignedPct } from '../utils/format';

interface TrendChartProps {
  points: ChartPoint[];
  horizons?: QuantHorizonForecast[];
  spotWti?: number;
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
      bandFill: 'fill-emerald-500/15 dark:fill-emerald-400/15',
      pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    };
  }
  if (direction === 'down') {
    return {
      stroke: 'stroke-rose-600 dark:stroke-rose-400',
      fill: 'fill-rose-600 dark:fill-rose-400',
      bandFill: 'fill-rose-500/15 dark:fill-rose-400/15',
      pill: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
    };
  }
  return {
    stroke: 'stroke-amber-600 dark:stroke-amber-400',
    fill: 'fill-amber-600 dark:fill-amber-400',
    bandFill: 'fill-amber-500/15 dark:fill-amber-400/15',
    pill: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  };
}

export function TrendChart({ points, horizons, spotWti, subtitle }: TrendChartProps) {
  const [subMode, setSubMode] = useState<'prices' | 'spread'>('prices');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const validHorizons = useMemo(
    () => (horizons ?? []).filter((h) => Number.isFinite(h.p50) && h.p50 > 0),
    [horizons]
  );

  const pricesMath = useMemo(() => {
    if (points.length === 0) return null;
    const width = 760;
    const height = 304;
    const padLeft = 54;
    const padRight = validHorizons.length > 0 ? 64 : 52;
    const padTop = 24;
    const padBottom = 38;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const nHist = points.length;
    const lastHistIdx = nHist - 1;
    const anchorWti = spotWti ?? points[lastHistIdx].wti;
    const hasForecast = subMode === 'prices' && validHorizons.length > 0;

    // Give forecast horizons readable horizontal spacing (~10% of history width per step)
    const stepGap = Math.max(1.8, nHist * 0.11);
    const horizonCoords = hasForecast
      ? validHorizons.map((h, i) => ({
          horizon: h,
          xCoord: lastHistIdx + stepGap * (i + 1),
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

    // Y-axis scaling
    const allVals: number[] = [];
    if (subMode === 'prices') {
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
    const pad = Math.max(0.4, (maxVal - minVal) * 0.18);
    const yMin = subMode === 'prices' ? Math.floor((minVal - pad) * 2) / 2 : Number((minVal - pad).toFixed(1));
    const yMax = subMode === 'prices' ? Math.ceil((maxVal + pad) * 2) / 2 : Number((maxVal + pad).toFixed(1));
    const span = Math.max(0.5, yMax - yMin);
    const yAt = (v: number) => padTop + ((yMax - v) / span) * plotH;

    const ticks = Array.from({ length: 5 }, (_, i) => {
      const value = yMin + (span * i) / 4;
      return { value, y: yAt(value) };
    });

    // Historical SVG paths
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

    // Spread SVG paths
    const spreads = points.map((p) => Number((p.brent - p.wti).toFixed(2)));
    const avgSpread = spreads.reduce((sum, s) => sum + s, 0) / spreads.length;
    const spreadPath = spreads
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xAtCoord(i).toFixed(1)} ${yAt(s).toFixed(1)}`)
      .join(' ');
    const spreadAreaPath =
      nHist > 1
        ? `${spreadPath} L ${xAtCoord(lastHistIdx).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xAtCoord(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    // Forecast fan SVG paths
    let fanPolygonPath = '';
    let fanUpperPath = '';
    let fanLowerPath = '';
    let p50Path = '';
    const primaryDirection: ForecastDirection = validHorizons[0]?.direction ?? 'neutral';

    if (hasForecast && horizonCoords.length > 0) {
      const coneNodes = [
        { x: xAtCoord(lastHistIdx), p10: anchorWti, p50: anchorWti, p90: anchorWti },
        ...horizonCoords.map(({ horizon, xCoord }) => ({
          x: xAtCoord(xCoord),
          p10: horizon.p90 > horizon.p10 ? horizon.p10 : horizon.p50,
          p50: horizon.p50,
          p90: horizon.p90 > horizon.p10 ? horizon.p90 : horizon.p50,
        })),
      ];

      p50Path = coneNodes
        .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${yAt(n.p50).toFixed(1)}`)
        .join(' ');

      const hasConeArea = coneNodes.some((n) => n.p90 > n.p10);
      if (hasConeArea) {
        fanUpperPath = coneNodes
          .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${yAt(n.p90).toFixed(1)}`)
          .join(' ');
        fanLowerPath = coneNodes
          .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${yAt(n.p10).toFixed(1)}`)
          .join(' ');
        const lowerRev = [...coneNodes]
          .reverse()
          .map((n) => `L ${n.x.toFixed(1)} ${yAt(n.p10).toFixed(1)}`)
          .join(' ');
        fanPolygonPath = `${fanUpperPath} ${lowerRev} Z`;
      }
    }

    // Compute Voronoi hit boxes across targets
    const hitBoxes = targets.map((t, i) => {
      const cx = xAtCoord(t.xCoord);
      const prevX = i > 0 ? xAtCoord(targets[i - 1].xCoord) : padLeft;
      const nextX =
        i < targets.length - 1 ? xAtCoord(targets[i + 1].xCoord) : padLeft + plotW;
      const left = i === 0 ? padLeft : (prevX + cx) / 2;
      const right = i === targets.length - 1 ? padLeft + plotW : (cx + nextX) / 2;
      return { left, width: Math.max(4, right - left) };
    });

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
      spreads,
      avgSpread,
      spreadPath,
      spreadAreaPath,
      fanPolygonPath,
      fanUpperPath,
      fanLowerPath,
      p50Path,
      primaryDirection,
    };
  }, [points, validHorizons, spotWti, subMode]);

  if (!pricesMath || points.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Brak punktów liczbowych do wyrysowania trendu.
      </div>
    );
  }

  const defaultIdx = pricesMath.lastHistIdx;
  const safeIdx =
    activeIdx !== null && activeIdx < pricesMath.targets.length ? activeIdx : defaultIdx;
  const focused = pricesMath.targets[safeIdx];
  const accent = getForecastAccent(pricesMath.primaryDirection);

  return (
    <div className="space-y-3">
      {/* Sub-mode switcher + dynamic focused readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
          {focused.kind === 'history' ? (
            subMode === 'prices' ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span className="h-0.5 w-3.5 rounded-full bg-slate-900 dark:bg-slate-100" aria-hidden="true" />
                  <span className="text-slate-500 dark:text-slate-400">Brent</span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {formatPrice(focused.brent)}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span className="h-0.5 w-3.5 rounded-full bg-amber-600 dark:bg-amber-400" aria-hidden="true" />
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
                  <span className="h-0.5 w-3.5 rounded-full bg-sky-600 dark:bg-sky-400" aria-hidden="true" />
                  <span className="text-slate-500 dark:text-slate-400">Spread Brent–WTI</span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {formatPrice(focused.spread)}
                  </strong>
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Śr. okresu {formatPrice(pricesMath.avgSpread)}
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
              return (
                <>
                  <span className={`rounded-md px-2 py-0.5 font-medium ${fcAccent.pill}`}>
                    Prognoza WTI ({fc.horizonLabel}): {probPct}% szans na {isUp ? 'wzrost' : 'spadek'}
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

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {focused.label}
          </span>
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium dark:bg-slate-900">
            <button
              type="button"
              onClick={() => {
                setSubMode('prices');
                setActiveIdx(null);
              }}
              className={`rounded-md px-2 py-1 transition-colors ${
                subMode === 'prices'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {validHorizons.length > 0 ? 'Notowania + Prognoza' : 'Ceny'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMode('spread');
                setActiveIdx(null);
              }}
              className={`rounded-md px-2 py-1 transition-colors ${
                subMode === 'spread'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Spread
            </button>
          </div>
        </div>
      </div>

      {/* Main SVG Plot */}
      <div className="relative w-full select-none">
        <svg
          viewBox={`0 0 ${pricesMath.width} ${pricesMath.height}`}
          className="h-auto w-full overflow-visible"
          role="img"
          aria-label={
            subMode === 'prices'
              ? 'Interaktywny wykres notowań Brent, WTI i prognozy Oil Quant'
              : 'Interaktywny wykres spreadu Brent–WTI'
          }
          onMouseLeave={() => setActiveIdx(null)}
        >
          <defs>
            <linearGradient id="brentTrendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.12" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="spreadTrendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0284c7" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#0284c7" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Y grid lines & price ticks */}
          {pricesMath.ticks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={pricesMath.padLeft}
                y1={tick.y}
                x2={pricesMath.width - pricesMath.padRight}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <text
                x={pricesMath.padLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                ${tick.value.toFixed(1)}
              </text>
            </g>
          ))}

          {subMode === 'prices' ? (
            <>
              {pricesMath.brentAreaPath && (
                <path
                  d={pricesMath.brentAreaPath}
                  fill="url(#brentTrendFill)"
                  className="text-slate-900 dark:text-slate-100"
                />
              )}

              {/* Forecast cone & P50 path */}
              {pricesMath.hasForecast && (
                <>
                  <line
                    x1={pricesMath.xAtCoord(pricesMath.lastHistIdx)}
                    y1={pricesMath.padTop}
                    x2={pricesMath.xAtCoord(pricesMath.lastHistIdx)}
                    y2={pricesMath.padTop + pricesMath.plotH}
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={pricesMath.xAtCoord(pricesMath.lastHistIdx)}
                    y={pricesMath.padTop - 7}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono text-[10px] font-medium dark:fill-slate-400"
                  >
                    Dziś
                  </text>

                  {pricesMath.fanPolygonPath && (
                    <path d={pricesMath.fanPolygonPath} className={accent.bandFill} />
                  )}
                  {pricesMath.fanUpperPath && (
                    <path
                      d={pricesMath.fanUpperPath}
                      fill="none"
                      className={accent.stroke}
                      strokeWidth="1"
                      strokeOpacity="0.45"
                      strokeDasharray="3 3"
                    />
                  )}
                  {pricesMath.fanLowerPath && (
                    <path
                      d={pricesMath.fanLowerPath}
                      fill="none"
                      className={accent.stroke}
                      strokeWidth="1"
                      strokeOpacity="0.45"
                      strokeDasharray="3 3"
                    />
                  )}
                  {pricesMath.p50Path && (
                    <path
                      d={pricesMath.p50Path}
                      fill="none"
                      className={accent.stroke}
                      strokeWidth="2.4"
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {pricesMath.horizonCoords.map(({ horizon, xCoord }) => (
                    <circle
                      key={`fc-node-${horizon.horizonDays}`}
                      cx={pricesMath.xAtCoord(xCoord)}
                      cy={pricesMath.yAt(horizon.p50)}
                      r="4.2"
                      className={`${getForecastAccent(horizon.direction).fill} stroke-white dark:stroke-[#141921]`}
                      strokeWidth="2"
                    />
                  ))}
                </>
              )}

              {/* Historical Brent & WTI lines */}
              <path
                d={pricesMath.brentPath}
                fill="none"
                className="stroke-slate-900 dark:stroke-slate-100"
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={pricesMath.wtiPath}
                fill="none"
                className="stroke-amber-600 dark:stroke-amber-400"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Endpoint price tags (Brent placed left of 'Dziś' when forecast cone extends right) */}
              <text
                x={
                  pricesMath.hasForecast
                    ? pricesMath.xAtCoord(pricesMath.lastHistIdx) - 7
                    : pricesMath.xAtCoord(pricesMath.lastHistIdx) + 7
                }
                y={
                  pricesMath.hasForecast
                    ? pricesMath.yAt(points[pricesMath.lastHistIdx].brent) - 7
                    : pricesMath.yAt(points[pricesMath.lastHistIdx].brent) + 3.5
                }
                textAnchor={pricesMath.hasForecast ? 'end' : 'start'}
                className="fill-slate-900 font-mono text-[10px] font-semibold dark:fill-slate-100"
              >
                {formatPrice(points[pricesMath.lastHistIdx].brent)}
              </text>
              {pricesMath.hasForecast ? (
                (() => {
                  const lastHc = pricesMath.horizonCoords[pricesMath.horizonCoords.length - 1];
                  return (
                    <text
                      x={pricesMath.xAtCoord(lastHc.xCoord) + 7}
                      y={pricesMath.yAt(lastHc.horizon.p50) + 3.5}
                      className={`${getForecastAccent(lastHc.horizon.direction).fill} font-mono text-[10px] font-semibold`}
                    >
                      {formatPrice(lastHc.horizon.p50)}
                    </text>
                  );
                })()
              ) : (
                <text
                  x={pricesMath.xAtCoord(pricesMath.lastHistIdx) + 7}
                  y={pricesMath.yAt(points[pricesMath.lastHistIdx].wti) + 3.5}
                  className="fill-amber-700 font-mono text-[10px] font-semibold dark:fill-amber-400"
                >
                  {formatPrice(points[pricesMath.lastHistIdx].wti)}
                </text>
              )}

              {/* Focused vertical guide & dots */}
              <line
                x1={pricesMath.xAtCoord(focused.xCoord)}
                y1={pricesMath.padTop}
                x2={pricesMath.xAtCoord(focused.xCoord)}
                y2={pricesMath.padTop + pricesMath.plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1"
              />
              {focused.kind === 'history' ? (
                <>
                  <circle
                    cx={pricesMath.xAtCoord(focused.xCoord)}
                    cy={pricesMath.yAt(focused.brent)}
                    r="4.5"
                    className="fill-slate-900 stroke-white dark:fill-slate-100 dark:stroke-[#141921]"
                    strokeWidth="2"
                  />
                  <circle
                    cx={pricesMath.xAtCoord(focused.xCoord)}
                    cy={pricesMath.yAt(focused.wti)}
                    r="4.5"
                    className="fill-amber-600 stroke-white dark:fill-amber-400 dark:stroke-[#141921]"
                    strokeWidth="2"
                  />
                </>
              ) : (
                <circle
                  cx={pricesMath.xAtCoord(focused.xCoord)}
                  cy={pricesMath.yAt(focused.horizon.p50)}
                  r="5.5"
                  className={`${getForecastAccent(focused.horizon.direction).fill} stroke-white dark:stroke-[#141921]`}
                  strokeWidth="2"
                />
              )}
            </>
          ) : (
            <>
              {/* Spread view */}
              {pricesMath.spreadAreaPath && (
                <path d={pricesMath.spreadAreaPath} fill="url(#spreadTrendFill)" />
              )}
              <line
                x1={pricesMath.padLeft}
                y1={pricesMath.yAt(pricesMath.avgSpread)}
                x2={pricesMath.width - pricesMath.padRight}
                y2={pricesMath.yAt(pricesMath.avgSpread)}
                className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={pricesMath.width - pricesMath.padRight + 6}
                y={pricesMath.yAt(pricesMath.avgSpread) + 3.5}
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                Śr. {formatPrice(pricesMath.avgSpread)}
              </text>
              <path
                d={pricesMath.spreadPath}
                fill="none"
                className="stroke-sky-600 dark:stroke-sky-400"
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <line
                x1={pricesMath.xAtCoord(focused.xCoord)}
                y1={pricesMath.padTop}
                x2={pricesMath.xAtCoord(focused.xCoord)}
                y2={pricesMath.padTop + pricesMath.plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="1"
              />
              {focused.kind === 'history' && (
                <circle
                  cx={pricesMath.xAtCoord(focused.xCoord)}
                  cy={pricesMath.yAt(focused.spread)}
                  r="4.8"
                  className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-[#141921]"
                  strokeWidth="2"
                />
              )}
            </>
          )}

          {/* X-axis labels */}
          {points.map((pt, i) => {
            const step = points.length > 7 ? Math.ceil(points.length / 6) : 1;
            const farFromLast = points.length - 1 - i >= Math.max(2, Math.floor(step / 2));
            const show = (i % step === 0 && farFromLast) || i === points.length - 1;
            if (!show) return null;
            return (
              <text
                key={`${pt.label}-${i}`}
                x={pricesMath.xAtCoord(i)}
                y={pricesMath.height - 10}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                {pt.label}
              </text>
            );
          })}
          {subMode === 'prices' &&
            pricesMath.horizonCoords.map(({ horizon, xCoord }) => (
              <text
                key={`fc-lbl-${horizon.horizonDays}`}
                x={pricesMath.xAtCoord(xCoord)}
                y={pricesMath.height - 10}
                textAnchor="middle"
                className={`${getForecastAccent(horizon.direction).fill} font-mono text-[11px] font-medium`}
              >
                +{horizon.horizonLabel}
              </text>
            ))}

          {/* Interactive hit zones */}
          {pricesMath.targets.map((target, i) => {
            const box = pricesMath.hitBoxes[i];
            if (!box) return null;
            return (
              <rect
                key={`hit-${target.label}-${i}`}
                x={box.left}
                y={pricesMath.padTop}
                width={box.width}
                height={pricesMath.plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setActiveIdx(i)}
                onTouchStart={() => setActiveIdx(i)}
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

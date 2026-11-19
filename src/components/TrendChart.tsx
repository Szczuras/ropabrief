import { useMemo, useState } from 'react';
import type { ChartPoint } from '../types';
import { formatPrice } from '../utils/format';

interface TrendChartProps {
  points: ChartPoint[];
  subtitle?: string;
}

export function TrendChart({ points, subtitle }: TrendChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const chartMath = useMemo(() => {
    if (points.length === 0) return null;
    const width = 760;
    const height = 280;
    const padLeft = 56;
    const padRight = 20;
    const padTop = 22;
    const padBottom = 38;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const all = points.flatMap((p) => [p.brent, p.wti]);
    const minVal = Math.min(...all);
    const maxVal = Math.max(...all);
    const pad = Math.max(0.5, (maxVal - minVal) * 0.18);
    const yMin = Math.floor((minVal - pad) * 2) / 2;
    const yMax = Math.ceil((maxVal + pad) * 2) / 2;
    const span = Math.max(0.5, yMax - yMin);

    const xAt = (i: number) =>
      padLeft + (points.length > 1 ? (i / (points.length - 1)) * plotW : plotW / 2);
    const yAt = (v: number) => padTop + ((yMax - v) / span) * plotH;

    const brentPath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.brent).toFixed(1)}`)
      .join(' ');
    const wtiPath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.wti).toFixed(1)}`)
      .join(' ');

    const areaPath =
      points.length > 1
        ? `${brentPath} L ${xAt(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    const ticks = Array.from({ length: 5 }, (_, i) => {
      const value = yMin + (span * i) / 4;
      return { value, y: yAt(value) };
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
      xAt,
      yAt,
      brentPath,
      wtiPath,
      areaPath,
      ticks,
    };
  }, [points]);

  if (!chartMath || points.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Brak punktów liczbowych do wyrysowania trendu.
      </div>
    );
  }

  const focusedIdx = activeIdx ?? points.length - 1;
  const focusedPoint = points[focusedIdx];
  const focusedSpread = Number((focusedPoint.brent - focusedPoint.wti).toFixed(2));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <span className="h-0.5 w-3.5 rounded-full bg-slate-900 dark:bg-slate-100" aria-hidden="true" />
            <span className="text-slate-500 dark:text-slate-400">Brent</span>
            <strong className="font-semibold text-slate-900 dark:text-white">
              {formatPrice(focusedPoint.brent)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <span className="h-0.5 w-3.5 rounded-full bg-amber-600 dark:bg-amber-400" aria-hidden="true" />
            <span className="text-slate-500 dark:text-slate-400">WTI</span>
            <strong className="font-semibold text-slate-900 dark:text-white">
              {formatPrice(focusedPoint.wti)}
            </strong>
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Spread {formatPrice(focusedSpread)}
          </span>
        </div>
        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
          {focusedPoint.label}
        </span>
      </div>

      <div className="relative w-full select-none">
        <svg
          viewBox={`0 0 ${chartMath.width} ${chartMath.height}`}
          className="h-auto w-full overflow-visible"
          role="img"
          aria-label="Interaktywny wykres notowań Brent i WTI"
          onMouseLeave={() => setActiveIdx(null)}
        >
          <defs>
            <linearGradient id="brentTrendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.10" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
            </linearGradient>
          </defs>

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
                x={chartMath.padLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                ${tick.value.toFixed(1)}
              </text>
            </g>
          ))}

          {chartMath.areaPath && (
            <path
              d={chartMath.areaPath}
              fill="url(#brentTrendFill)"
              className="text-slate-900 dark:text-slate-100"
            />
          )}

          <path
            d={chartMath.brentPath}
            fill="none"
            className="stroke-slate-900 dark:stroke-slate-100"
            strokeWidth="2.5"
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

          {/* Active vertical guide */}
          <line
            x1={chartMath.xAt(focusedIdx)}
            y1={chartMath.padTop}
            x2={chartMath.xAt(focusedIdx)}
            y2={chartMath.padTop + chartMath.plotH}
            className="stroke-slate-300 dark:stroke-slate-700"
            strokeWidth="1"
          />

          <circle
            cx={chartMath.xAt(focusedIdx)}
            cy={chartMath.yAt(focusedPoint.brent)}
            r="4.5"
            className="fill-slate-900 stroke-white dark:fill-slate-100 dark:stroke-[#141921]"
            strokeWidth="2"
          />
          <circle
            cx={chartMath.xAt(focusedIdx)}
            cy={chartMath.yAt(focusedPoint.wti)}
            r="4.5"
            className="fill-amber-600 stroke-white dark:fill-amber-400 dark:stroke-[#141921]"
            strokeWidth="2"
          />

          {/* X-axis labels */}
          {points.map((pt, i) => {
            const step = points.length > 7 ? Math.ceil(points.length / 6) : 1;
            const show = i % step === 0 || i === points.length - 1;
            if (!show) return null;
            return (
              <text
                key={`${pt.label}-${i}`}
                x={chartMath.xAt(i)}
                y={chartMath.height - 10}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[11px] dark:fill-slate-400"
              >
                {pt.label}
              </text>
            );
          })}

          {/* Touch/pointer hit columns */}
          {points.map((pt, i) => {
            const colWidth = points.length > 1 ? chartMath.plotW / (points.length - 1) : chartMath.plotW;
            const x = Math.max(chartMath.padLeft, chartMath.xAt(i) - colWidth / 2);
            return (
              <rect
                key={`hit-${pt.label}-${i}`}
                x={x}
                y={chartMath.padTop}
                width={colWidth}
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

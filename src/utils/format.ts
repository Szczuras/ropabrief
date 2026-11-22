import type { DailyReport, ForecastDirection, NewsImpact, ReportSource } from '../types';

const MONTHS_SHORT_PL = [
  'sty',
  'lut',
  'mar',
  'kwi',
  'maj',
  'cze',
  'lip',
  'sie',
  'wrz',
  'paź',
  'lis',
  'gru',
];

const WEEKDAYS_SHORT_PL = ['Nd', 'Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob'];

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [year, month, day] = parts;
  return `${day} ${MONTHS_SHORT_PL[month - 1] ?? ''} ${year}`;
}

export function formatDayChip(isoDate: string): { weekday: string; day: string; month: string } {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return { weekday: '', day: isoDate, month: '' };
  }
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  return {
    weekday: WEEKDAYS_SHORT_PL[date.getUTCDay()] ?? '',
    day: String(day),
    month: MONTHS_SHORT_PL[month - 1] ?? '',
  };
}

export function formatTime(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

export function formatPrice(val: number): string {
  return `$${val.toFixed(2)}`;
}

export function formatSignedUsd(val: number): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toFixed(2)}`;
}

export function formatSignedPct(val: number): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}${Math.abs(val).toFixed(2)}%`;
}

export function getSourceLabel(source: ReportSource): string {
  switch (source) {
    case 'telegram-bot':
      return 'Bot Telegram';
    case 'gemini-live':
      return 'Gemini Live';
    case 'demo':
      return 'Raport przykładowy';
  }
}

export function getDirectionLabel(direction: ForecastDirection): string {
  switch (direction) {
    case 'up':
      return 'Wzrost';
    case 'down':
      return 'Spadek';
    case 'neutral':
      return 'Neutralny';
  }
}

export function getImpactLabel(impact: NewsImpact): string {
  switch (impact) {
    case 'bullish':
      return 'Pro-wzrostowy';
    case 'bearish':
      return 'Pro-spadkowy';
    case 'neutral':
      return 'Neutralny';
  }
}

export interface ForecastOutcome {
  status: 'hit' | 'miss' | 'pending';
  label: string;
  actualChangePct?: number;
  inTargetRange?: boolean;
}

function extractPrimaryWtiRange(report: DailyReport): { p10: number; p90: number } | null {
  const firstHorizon = report.forecast.horizons?.[0];
  if (firstHorizon && firstHorizon.p90 > firstHorizon.p10) {
    return { p10: firstHorizon.p10, p90: firstHorizon.p90 };
  }
  const match = (report.forecast.targetRange || '').match(/\$([\d.]+)\s*[–-]\s*\$([\d.]+)/);
  if (match) {
    const p10 = Number(match[1]);
    const p90 = Number(match[2]);
    if (Number.isFinite(p10) && Number.isFinite(p90) && p90 >= p10) {
      return { p10, p90 };
    }
  }
  return null;
}

export function evaluateForecastOutcome(
  report: DailyReport,
  nextChronologicalReport?: DailyReport
): ForecastOutcome {
  if (!nextChronologicalReport) {
    return { status: 'pending', label: 'Oczekuje na kolejną sesję' };
  }

  const nextWti = nextChronologicalReport.wti.price;
  const diff = nextWti - report.wti.price;
  const pct = report.wti.price > 0 ? Number(((diff / report.wti.price) * 100).toFixed(2)) : 0;
  const range = extractPrimaryWtiRange(report);
  const inTargetRange = range ? nextWti >= range.p10 && nextWti <= range.p90 : undefined;

  if (report.forecast.direction === 'up') {
    return diff > 0
      ? { status: 'hit', label: 'Trafiona', actualChangePct: pct, inTargetRange }
      : { status: 'miss', label: 'Nietrafiona', actualChangePct: pct, inTargetRange };
  }
  if (report.forecast.direction === 'down') {
    return diff < 0
      ? { status: 'hit', label: 'Trafiona', actualChangePct: pct, inTargetRange }
      : { status: 'miss', label: 'Nietrafiona', actualChangePct: pct, inTargetRange };
  }
  // Neutral forecast considered accurate when move stays within +/- 0.8%
  return Math.abs(pct) <= 0.8
    ? { status: 'hit', label: 'Trafiona', actualChangePct: pct, inTargetRange }
    : { status: 'miss', label: 'Nietrafiona', actualChangePct: pct, inTargetRange };
}

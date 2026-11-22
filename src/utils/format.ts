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

const WEEKDAYS_SHORT_PL = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So'];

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

export function formatSessionAndSync(
  reportDate: string,
  createdAt: string
): { sessionLabel: string; syncLabel: string | null } {
  const sessionLabel = `Sesja: ${formatShortDate(reportDate)}`;
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) {
    return { sessionLabel, syncLabel: null };
  }
  const timeStr = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const localY = d.getFullYear();
  const localM = String(d.getMonth() + 1).padStart(2, '0');
  const localD = String(d.getDate()).padStart(2, '0');
  const localIso = `${localY}-${localM}-${localD}`;
  if (localIso === reportDate) {
    return { sessionLabel, syncLabel: `Zapis: ${timeStr}` };
  }
  const chip = formatDayChip(localIso);
  return { sessionLabel, syncLabel: `Zapis: ${chip.day} ${chip.month}, ${timeStr}` };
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
      return 'Oil Quant · Telegram';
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
      return 'Wzrostowy';
    case 'bearish':
      return 'Spadkowy';
    case 'neutral':
      return 'Neutralny';
  }
}

const SAFE_UPLOAD_IMAGE_RE =
  /^\/api\/uploads\/(?:chart-\d{4}-\d{2}-\d{2}-[a-f0-9]{8,16}|bot-\d{10,16}-[a-f0-9]{8,16})\.(?:png|jpe?g|webp)$/i;

export function toSafeExternalUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('//')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Reject malformed URLs
  }
  return null;
}

export function toSafeImageUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (SAFE_UPLOAD_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject malformed URLs
  }
  return null;
}

export interface ForecastOutcome {
  status: 'hit' | 'miss' | 'pending';
  label: string;
  actualChangePct?: number;
  inTargetRange?: boolean;
  evaluationType?: 'horizon' | 'interim';
  sessionsElapsed?: number;
  targetHorizonDays?: number;
  evaluatedDate?: string;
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

export function buildWtiPriceCalendar(reports: DailyReport[]): Array<{ date: string; wti: number }> {
  const byDate = new Map<string, number>();
  for (const r of reports) {
    if (r.chart.series) {
      for (const pt of r.chart.series) {
        if (pt.date && Number.isFinite(pt.wti) && pt.wti > 0) {
          byDate.set(pt.date, pt.wti);
        }
      }
    }
  }
  for (const r of reports) {
    if (r.reportDate && Number.isFinite(r.wti.price) && r.wti.price > 0) {
      byDate.set(r.reportDate, r.wti.price);
    }
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, wti]) => ({ date, wti }));
}

export function evaluateForecastAgainstCalendar(
  report: DailyReport,
  calendar: Array<{ date: string; wti: number }>
): ForecastOutcome {
  const targetHorizonDays = report.forecast.horizons?.[0]?.horizonDays ?? 5;
  const futurePoints = calendar.filter((pt) => pt.date > report.reportDate);

  if (futurePoints.length === 0) {
    return {
      status: 'pending',
      label: `Oczekuje na kolejne sesje (cel T+${targetHorizonDays})`,
      targetHorizonDays,
    };
  }

  const isFullHorizon = futurePoints.length >= targetHorizonDays;
  const targetPt = isFullHorizon
    ? futurePoints[targetHorizonDays - 1]
    : futurePoints[futurePoints.length - 1];
  const sessionsElapsed = isFullHorizon ? targetHorizonDays : futurePoints.length;

  const targetWti = targetPt.wti;
  const diff = targetWti - report.wti.price;
  const pct = report.wti.price > 0 ? Number(((diff / report.wti.price) * 100).toFixed(2)) : 0;
  const range = extractPrimaryWtiRange(report);
  const inTargetRange = range ? targetWti >= range.p10 && targetWti <= range.p90 : undefined;

  let isHit = false;
  if (report.forecast.direction === 'up') {
    isHit = diff > 0;
  } else if (report.forecast.direction === 'down') {
    isHit = diff < 0;
  } else {
    // Neutral forecast considered accurate when move stays within +/- 0.8%
    isHit = Math.abs(pct) <= 0.8;
  }

  return {
    status: isHit ? 'hit' : 'miss',
    label: isHit ? 'Trafiona' : 'Nietrafiona',
    actualChangePct: pct,
    inTargetRange,
    evaluationType: isFullHorizon ? 'horizon' : 'interim',
    sessionsElapsed,
    targetHorizonDays,
    evaluatedDate: targetPt.date,
  };
}

export function evaluateForecastOutcome(
  report: DailyReport,
  nextChronologicalReport?: DailyReport
): ForecastOutcome {
  const calendar = nextChronologicalReport
    ? buildWtiPriceCalendar([report, nextChronologicalReport])
    : buildWtiPriceCalendar([report]);
  return evaluateForecastAgainstCalendar(report, calendar);
}

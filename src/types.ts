export type ForecastDirection = 'up' | 'down' | 'neutral';

export type NewsImpact = 'bullish' | 'bearish' | 'neutral';

export type ReportSource = 'telegram-bot' | 'gemini-live' | 'demo';

export interface QuoteMetric {
  price: number;
  changeUsd: number;
  changePct: number;
  high?: number;
  low?: number;
}

export interface NewsDriver {
  title: string;
  summary?: string;
  category?: string;
  confidence?: number;
  impact: NewsImpact;
  source?: string;
  url?: string;
}

export interface ChartPoint {
  date?: string;
  label: string;
  brent: number;
  wti: number;
}

export interface QuantHorizonForecast {
  horizonDays: number;
  horizonLabel: string;
  pUp: number;
  direction: ForecastDirection;
  p10: number;
  p50: number;
  p90: number;
}

export interface MacroContext {
  rsi14?: number;
  dxyChange5dPct?: number;
  realizedVol20dPct?: number;
  volRatio5to20?: number;
  wtiChange5dPct?: number;
}

export interface RegimeAnalog {
  date: string;
  similarity: number;
  close: number;
  return5dPct?: number;
  return10dPct?: number;
}

export interface ForecastInfo {
  direction: ForecastDirection;
  confidence?: string;
  targetRange?: string;
  horizon?: string;
  summary: string;
  newsDrivers: NewsDriver[];
  horizons?: QuantHorizonForecast[];
  macro?: MacroContext;
  analogs?: RegimeAnalog[];
}

export interface ChartPayload {
  imageUrl?: string;
  caption?: string;
  series?: ChartPoint[];
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface BacktestHorizonMetrics {
  horizonDays: number;
  horizonLabel: string;
  numPredictions: number;
  directionalAccuracyPct: number;
  coverage80Pct: number;
  meanPinballLoss: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  winRatePct: number;
  numTrades: number;
  txCostBps: number;
}

export interface BacktestSummary {
  asOf?: string;
  trainWindowDays?: number;
  purgeDays?: number;
  txCostBps?: number;
  horizons: BacktestHorizonMetrics[];
}

export interface DailyReport {
  id: string;
  reportDate: string; // YYYY-MM-DD
  createdAt: string; // ISO timestamp
  source: ReportSource;
  headline: string;
  brent: QuoteMetric;
  wti: QuoteMetric;
  spread: number;
  forecast: ForecastInfo;
  aiCommentary: string;
  chart: ChartPayload;
  groundingSources?: GroundingSource[];
  backtest?: BacktestSummary;
}

export interface WebhookConfigInfo {
  webhookUrl: string;
  token: string;
  isEnvManaged: boolean;
  totalReports: number;
  lastReceivedAt: string | null;
}

export type ActiveTab = 'briefing' | 'history';

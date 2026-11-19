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
  impact: NewsImpact;
  source?: string;
  url?: string;
}

export interface ChartPoint {
  label: string;
  brent: number;
  wti: number;
}

export interface ForecastInfo {
  direction: ForecastDirection;
  confidence?: string;
  targetRange?: string;
  horizon?: string;
  summary: string;
  newsDrivers: NewsDriver[];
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
}

export interface WebhookConfigInfo {
  webhookUrl: string;
  token: string;
  isEnvManaged: boolean;
  totalReports: number;
  lastReceivedAt: string | null;
}

export type ActiveTab = 'briefing' | 'history' | 'integration';

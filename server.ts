// Express API server, webhook ingestion, and static SPA host
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import type {
  BacktestHorizonMetrics,
  BacktestSummary,
  ChartPoint,
  DailyReport,
  ForecastDirection,
  MacroContext,
  NewsDriver,
  NewsImpact,
  QuantHorizonForecast,
  RegimeAnalog,
} from './src/types.ts';
import {
  detectRasterImageExt,
  ensureLocalChartFile,
  getActiveWebhookToken,
  getUploadsDir,
  isSafeChartFilename,
  listReportsWithMeta,
  persistChartBuffer,
  sanitizeSafeChartUrl,
  saveBase64ChartImage,
  upsertReport,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const uploadsDir = getUploadsDir();
fs.mkdirSync(uploadsDir, { recursive: true });

class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
    fields: 40,
    fieldSize: 2 * 1024 * 1024,
  },
});

function timingSafeTokenEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf-8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf-8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function createRateLimiter(options: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_TRACKED_IPS = 5000;

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const current = hits.get(key);

    if (!current || current.resetAt <= now) {
      if (hits.size >= MAX_TRACKED_IPS) {
        for (const [k, v] of hits) {
          if (v.resetAt <= now) hits.delete(k);
        }
        if (hits.size >= MAX_TRACKED_IPS) {
          const oldest = hits.keys().next().value;
          if (oldest) hits.delete(oldest);
        }
      }
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    current.count += 1;
    if (current.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: 'Zbyt wiele żądań. Spróbuj ponownie za chwilę.' });
      return;
    }

    next();
  };
}

function parseNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Number(value.toFixed(2));
  if (typeof value === 'string') {
    const cleaned = value.replace(',', '.').replace(/[^\d.-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return Number(parsed.toFixed(2));
  }
  return fallback;
}

function parseRawNumber(value: unknown, fallback = NaN): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(',', '.').replace(/[^\d.-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

const CATALYST_LABELS_PL: Record<string, string> = {
  supply_cut: 'Ograniczenie podaży',
  supply_glut: 'Nadpodaż',
  geopolitical: 'Geopolityka',
  demand_macro: 'Globalny popyt',
  eia_inventory: 'Zapasy ropy w USA',
  usd_rates: 'Dolar i stopy proc.',
};

const GENERIC_FALLBACK_TITLES = new Set([
  'dane o zapasach ropy w usa',
  'sytuacja na rynku ropy',
  'napięcia geopolityczne i ryzyko dla dostaw',
  'wzrost produkcji i ryzyko nadpodaży ropy',
  'ograniczenie wydobycia ropy przez producentów',
  'spadek zapasów ropy w usa',
  'wzrost zapasów ropy w usa',
  'złagodzenie napięć geopolitycznych',
  'umocnienie dolara i wyższe stopy procentowe',
  'osłabienie dolara i perspektywa niższych stóp',
  'ożywienie globalnego popytu na paliwa',
  'obawy o spowolnienie gospodarcze i popyt',
  'wiadomość rynkowa bez wpływu na ropę',
]);

function parseDirection(value: unknown): ForecastDirection {
  const v = String(value ?? '').toLowerCase();
  if (v.includes('up') || v.includes('wzrost') || v.includes('bull') || v.includes('long')) return 'up';
  if (v.includes('down') || v.includes('spadek') || v.includes('bear') || v.includes('short')) return 'down';
  return 'neutral';
}

function parseImpact(value: unknown): NewsImpact {
  const v = String(value ?? '').toLowerCase();
  if (v.includes('bull') || v.includes('wzrost') || v.includes('up') || v.includes('pozyt')) return 'bullish';
  if (v.includes('bear') || v.includes('spadek') || v.includes('down') || v.includes('negat')) return 'bearish';
  return 'neutral';
}

function maybeJsonParse(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

async function normalizeWebhookPayload(
  rawBody: Record<string, unknown>,
  uploadedFile?: Express.Multer.File
): Promise<DailyReport> {
  // Support multipart where JSON is sent inside a "payload" or "data" field
  const embedded = maybeJsonParse(rawBody.payload ?? rawBody.data);
  const body: Record<string, unknown> =
    embedded && typeof embedded === 'object' && !Array.isArray(embedded)
      ? { ...rawBody, ...(embedded as Record<string, unknown>) }
      : rawBody;

  const brentObj = (maybeJsonParse(body.brent) as Record<string, unknown> | undefined) ?? {};
  const wtiObj = (maybeJsonParse(body.wti) as Record<string, unknown> | undefined) ?? {};
  const snapshotObj =
    (maybeJsonParse(body.market_snapshot ?? body.marketSnapshot) as Record<string, unknown> | undefined) ?? {};
  const forecastObj = (maybeJsonParse(body.forecast) as Record<string, unknown> | undefined) ?? {};
  const rawQuantForecasts = maybeJsonParse(body.forecasts);
  const chartObj = (maybeJsonParse(body.chart) as Record<string, unknown> | undefined) ?? {};

  // Support oil-quant-rag-engine native fields (spot_price + market_snapshot.brent_price)
  const wtiPrice = parseNumber(
    wtiObj.price ?? body.wti_price ?? body.wtiPrice ?? body.spot_price ?? snapshotObj.wti_price ?? body.wti,
    NaN
  );
  const brentFromSpread =
    Number.isFinite(wtiPrice) && snapshotObj.wti_brent_spread !== undefined
      ? Number((wtiPrice - parseNumber(snapshotObj.wti_brent_spread, 0)).toFixed(2))
      : NaN;
  const brentPrice = parseNumber(
    brentObj.price ?? body.brent_price ?? body.brentPrice ?? snapshotObj.brent_price ?? brentFromSpread ?? body.brent,
    NaN
  );

  if (!Number.isFinite(brentPrice) || !Number.isFinite(wtiPrice)) {
    throw new ValidationError(
      'Wymagane są poprawne ceny Brent i WTI (np. brent.price i wti.price, lub spot_price i market_snapshot.brent_price).'
    );
  }

  const brentRet1dPct =
    snapshotObj.brent_ret_1d_pct !== undefined ? parseNumber(snapshotObj.brent_ret_1d_pct, NaN) : NaN;
  const derivedBrentChangeUsd = Number.isFinite(brentRet1dPct)
    ? Number(((brentPrice * brentRet1dPct) / 100).toFixed(2))
    : 0;

  const brentChangeUsd = parseNumber(
    brentObj.changeUsd ?? brentObj.change_usd ?? body.brent_change_usd ?? body.brentChangeUsd ?? snapshotObj.brent_change_usd,
    derivedBrentChangeUsd
  );
  const brentChangePct = parseNumber(
    brentObj.changePct ?? brentObj.change_pct ?? body.brent_change_pct ?? body.brentChangePct ?? snapshotObj.brent_change_pct ?? snapshotObj.brent_ret_1d_pct,
    brentPrice > 0 ? Number(((brentChangeUsd / brentPrice) * 100).toFixed(2)) : 0
  );

  const snapshotRet1dPct =
    snapshotObj.ret_1d_pct !== undefined
      ? parseNumber(snapshotObj.ret_1d_pct, NaN)
      : snapshotObj.ret_1d !== undefined
        ? Number((parseNumber(snapshotObj.ret_1d, NaN) * 100).toFixed(2))
        : NaN;
  const derivedWtiChangeUsd = Number.isFinite(snapshotRet1dPct)
    ? Number(((wtiPrice * snapshotRet1dPct) / 100).toFixed(2))
    : 0;

  const wtiChangeUsd = parseNumber(
    wtiObj.changeUsd ?? wtiObj.change_usd ?? body.wti_change_usd ?? body.wtiChangeUsd ?? snapshotObj.wti_change_usd,
    derivedWtiChangeUsd
  );
  const wtiChangePct = parseNumber(
    wtiObj.changePct ?? wtiObj.change_pct ?? body.wti_change_pct ?? body.wtiChangePct ?? snapshotObj.wti_change_pct ?? snapshotRet1dPct,
    wtiPrice > 0 ? Number(((wtiChangeUsd / wtiPrice) * 100).toFixed(2)) : 0
  );

  const reportDateRaw = String(
    body.reportDate ?? body.report_date ?? body.market_date ?? body.date ?? ''
  ).trim();
  const reportDate = /^\d{4}-\d{2}-\d{2}$/.test(reportDateRaw)
    ? reportDateRaw
    : new Date().toISOString().slice(0, 10);

  // Extract quantile forecast from oil-quant-rag-engine's forecasts dict/list if present
  const quantForecastList: Array<Record<string, unknown>> = Array.isArray(rawQuantForecasts)
    ? (rawQuantForecasts as Array<Record<string, unknown>>)
    : rawQuantForecasts && typeof rawQuantForecasts === 'object'
      ? Object.values(rawQuantForecasts as Record<string, Record<string, unknown>>)
      : [];
  quantForecastList.sort(
    (a, b) => parseNumber(a.horizon_days, 999) - parseNumber(b.horizon_days, 999)
  );
  const primaryQuantFc = quantForecastList[0];

  const rawDrivers = maybeJsonParse(
    forecastObj.newsDrivers ??
      forecastObj.news_drivers ??
      body.newsDrivers ??
      body.news_drivers ??
      body.catalysts ??
      body.scored_catalysts ??
      body.news
  );
  const seenDriverKeys = new Set<string>();
  const rawDriversList = Array.isArray(rawDrivers) ? rawDrivers : [];
  const nonNoiseRawDrivers = rawDriversList.filter((entry) => {
    if (typeof entry === 'string') return true;
    const obj = entry as Record<string, unknown>;
    return String(obj.catalyst ?? '').toLowerCase() !== 'noise';
  });
  const effectiveRawDrivers = nonNoiseRawDrivers.length > 0 ? nonNoiseRawDrivers : rawDriversList;

  const newsDrivers: NewsDriver[] = effectiveRawDrivers
    .map((entry) => {
      if (typeof entry === 'string') {
        const cleaned = entry.replace(/^\[[^\]]+\]\s*/g, '').trim();
        return { title: cleaned, impact: 'neutral' as NewsImpact };
      }
      const obj = entry as Record<string, unknown>;
      const reasonStr =
        typeof obj.reason === 'string' ? obj.reason.replace(/^\[[^\]]+\]\s*/g, '').trim() : '';
      const hasReasonSep = reasonStr.includes(' — ');
      const reasonTitle = hasReasonSep ? reasonStr.split(' — ', 1)[0].trim() : '';
      const reasonSummary = hasReasonSep ? reasonStr.slice(reasonStr.indexOf(' — ') + 3).trim() : '';

      const rawTextTitle =
        typeof obj.raw_title === 'string'
          ? obj.raw_title.replace(/^\[[^\]]+\]\s*/g, '').trim()
          : typeof obj.text === 'string'
            ? obj.text.replace(/^\[[^\]]+\]\s*/g, '').split(' — ', 1)[0].trim()
            : '';
      const plTitle =
        typeof obj.pl_title === 'string'
          ? obj.pl_title.replace(/^\[[^\]]+\]\s*/g, '').trim()
          : reasonTitle;
      const plSummary =
        typeof obj.pl_summary === 'string'
          ? obj.pl_summary.trim()
          : reasonSummary;

      const explicitTitle = String(obj.title ?? obj.headline ?? '').replace(/^\[[^\]]+\]\s*/g, '').trim();
      const catKey = String(obj.catalyst ?? '').trim().toLowerCase();
      const categoryLabel =
        (typeof obj.category === 'string' && obj.category.trim()) ||
        CATALYST_LABELS_PL[catKey] ||
        undefined;

      const isFallback =
        Boolean(obj.is_fallback) ||
        (typeof obj.reason === 'string' && obj.reason.trim().startsWith('[keyword-fallback]')) ||
        (plTitle ? GENERIC_FALLBACK_TITLES.has(plTitle.toLowerCase()) : false);

      let finalTitle = explicitTitle;
      let finalCategory = categoryLabel;
      let finalSummary: string | undefined =
        typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim() : undefined;

      if (!finalTitle) {
        if (isFallback && rawTextTitle) {
          finalTitle = rawTextTitle;
          finalCategory = finalCategory || plTitle || undefined;
          finalSummary = finalSummary || plSummary || undefined;
        } else {
          finalTitle = plTitle || rawTextTitle || reasonStr;
          finalSummary = finalSummary || plSummary || undefined;
        }
      } else {
        finalSummary = finalSummary || plSummary || undefined;
      }

      const rawUrl = typeof obj.url === 'string' ? obj.url.trim() : '';
      const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined;
      const rawConf = parseRawNumber(obj.confidence, NaN);

      const driver: NewsDriver = {
        title: finalTitle,
        impact: parseImpact(obj.impact ?? obj.oil_impact ?? obj.sentiment),
      };
      if (finalSummary && finalSummary.toLowerCase() !== finalTitle.toLowerCase()) {
        driver.summary = finalSummary;
      }
      if (finalCategory) driver.category = finalCategory;
      if (Number.isFinite(rawConf) && rawConf >= 0 && rawConf <= 1) {
        driver.confidence = Number(rawConf.toFixed(2));
      }
      if (obj.source) driver.source = String(obj.source);
      if (safeUrl) driver.url = safeUrl;
      return driver;
    })
    .filter((item) => {
      if (!item.title) return false;
      const key = item.title.toLowerCase();
      if (seenDriverKeys.has(key)) return false;
      seenDriverKeys.add(key);
      return true;
    })
    .slice(0, 6);

  const rawSeries = maybeJsonParse(chartObj.series ?? body.series ?? body.chartSeries);
  const series: ChartPoint[] | undefined = Array.isArray(rawSeries)
    ? rawSeries
        .slice(-90)
        .map((pt) => {
          const obj = pt as Record<string, unknown>;
          const dateVal =
            typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date.trim())
              ? obj.date.trim()
              : undefined;
          const point: ChartPoint = {
            label: String(obj.label ?? obj.time ?? obj.date ?? '').slice(0, 24),
            brent: parseNumber(obj.brent, NaN),
            wti: parseNumber(obj.wti, NaN),
          };
          if (dateVal) point.date = dateVal;
          return point;
        })
        .filter((pt) => pt.label && Number.isFinite(pt.brent) && Number.isFinite(pt.wti))
    : undefined;

  let imageUrl: string | undefined;
  if (uploadedFile) {
    const buf = uploadedFile.buffer;
    const verifiedExt = detectRasterImageExt(buf);
    if (!verifiedExt) {
      throw new ValidationError(
        'Nieprawidłowy format pliku wykresu. Dozwolone są wyłącznie obrazy PNG, JPEG lub WEBP.'
      );
    }
    const digest = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
    const chartFilename = `chart-${reportDate}-${digest}${verifiedExt}`;
    imageUrl = await persistChartBuffer(chartFilename, buf);
  } else {
    const base64Input =
      (typeof chartObj.imageBase64 === 'string' && chartObj.imageBase64) ||
      (typeof chartObj.imageDataUrl === 'string' && chartObj.imageDataUrl) ||
      (typeof body.chart_base64 === 'string' && body.chart_base64) ||
      (typeof body.chartBase64 === 'string' && body.chartBase64) ||
      (typeof body.chartImageBase64 === 'string' && body.chartImageBase64);

    if (base64Input) {
      imageUrl = await saveBase64ChartImage(base64Input, reportDate);
    } else if (typeof chartObj.imageUrl === 'string' && chartObj.imageUrl.trim()) {
      imageUrl = sanitizeSafeChartUrl(chartObj.imageUrl);
    } else if (typeof body.chart_url === 'string' && body.chart_url.trim()) {
      imageUrl = sanitizeSafeChartUrl(body.chart_url);
    }
  }

  const horizons: QuantHorizonForecast[] = quantForecastList
    .slice(0, 6)
    .map((fc) => {
      const horizonDays = Math.round(parseRawNumber(fc.horizon_days, NaN));
      const pUpRaw = parseRawNumber(fc.p_up, NaN);
      const p10 = parseNumber(fc.p10_price, NaN);
      const p50 = parseNumber(fc.p50_price, NaN);
      const p90 = parseNumber(fc.p90_price, NaN);
      if (!Number.isFinite(horizonDays) || !Number.isFinite(pUpRaw) || !Number.isFinite(p50)) {
        return null;
      }
      const direction: ForecastDirection =
        pUpRaw >= 0.55 ? 'up' : pUpRaw <= 0.45 ? 'down' : 'neutral';
      return {
        horizonDays,
        horizonLabel: horizonDays === 10 || horizonDays === 14 ? '2 tyg.' : `${horizonDays} dni`,
        pUp: Number(pUpRaw.toFixed(4)),
        direction,
        p10: Number.isFinite(p10) ? p10 : p50,
        p50,
        p90: Number.isFinite(p90) ? p90 : p50,
      };
    })
    .filter((item): item is QuantHorizonForecast => item !== null);

  const macroObj = (maybeJsonParse(body.macro) as Record<string, unknown> | undefined) ?? {};
  const rsi14 = parseNumber(macroObj.rsi_14, NaN);
  const dxy5d = parseNumber(macroObj.dxy_ret_5d_pct ?? snapshotObj.dxy_ret_5d_pct, NaN);
  const rawVol20dPct = parseNumber(macroObj.realized_vol_20d_pct, NaN);
  const rawVol20dFrac = parseRawNumber(snapshotObj.realized_vol_20d, NaN);
  const realizedVol20dPct = Number.isFinite(rawVol20dPct)
    ? rawVol20dPct
    : Number.isFinite(rawVol20dFrac)
      ? Number((rawVol20dFrac * 100).toFixed(1))
      : NaN;
  const volRatio5to20 = parseNumber(macroObj.vol_ratio_5_20 ?? snapshotObj.vol_ratio_5_20, NaN);
  const wtiChange5dPct = parseNumber(macroObj.ret_5d_pct ?? snapshotObj.ret_5d_pct, NaN);

  const macro: MacroContext = {};
  if (Number.isFinite(rsi14)) macro.rsi14 = rsi14;
  if (Number.isFinite(dxy5d)) macro.dxyChange5dPct = dxy5d;
  if (Number.isFinite(realizedVol20dPct)) macro.realizedVol20dPct = realizedVol20dPct;
  if (Number.isFinite(volRatio5to20)) macro.volRatio5to20 = volRatio5to20;
  if (Number.isFinite(wtiChange5dPct)) macro.wtiChange5dPct = wtiChange5dPct;

  const rawAnalogs = maybeJsonParse(body.market_analogs ?? body.analogs);
  const analogs: RegimeAnalog[] = Array.isArray(rawAnalogs)
    ? rawAnalogs
        .slice(0, 3)
        .map((entry): RegimeAnalog | null => {
          const obj = entry as Record<string, unknown>;
          const dateStr = String(obj.date ?? '').trim();
          const similarity = parseRawNumber(obj.similarity, NaN);
          const closePx = parseNumber(obj.close, NaN);
          if (!dateStr || !Number.isFinite(similarity)) return null;
          const fwd = (maybeJsonParse(obj.forward_returns) as Record<string, unknown> | undefined) ?? {};
          const r5 = parseRawNumber(fwd['5'] ?? fwd[5], NaN);
          const r10 = parseRawNumber(fwd['10'] ?? fwd[10], NaN);
          const item: RegimeAnalog = {
            date: dateStr,
            similarity: Number(similarity.toFixed(3)),
            close: Number.isFinite(closePx) ? closePx : 0,
          };
          if (Number.isFinite(r5)) item.return5dPct = Number((r5 * 100).toFixed(2));
          if (Number.isFinite(r10)) item.return10dPct = Number((r10 * 100).toFixed(2));
          return item;
        })
        .filter((item): item is RegimeAnalog => item !== null)
    : [];

  const quantPUp = primaryQuantFc ? parseRawNumber(primaryQuantFc.p_up, NaN) : NaN;
  const quantP10 = primaryQuantFc ? parseNumber(primaryQuantFc.p10_price, NaN) : NaN;
  const quantP50 = primaryQuantFc ? parseNumber(primaryQuantFc.p50_price, NaN) : NaN;
  const quantP90 = primaryQuantFc ? parseNumber(primaryQuantFc.p90_price, NaN) : NaN;
  const quantHorizonDays = primaryQuantFc ? Math.round(parseRawNumber(primaryQuantFc.horizon_days, NaN)) : NaN;

  const derivedDirection: ForecastDirection =
    Number.isFinite(quantPUp)
      ? quantPUp >= 0.55
        ? 'up'
        : quantPUp <= 0.45
          ? 'down'
          : 'neutral'
      : 'neutral';

  const derivedConfidence = Number.isFinite(quantPUp)
    ? `${Math.round(Math.max(quantPUp, 1 - quantPUp) * 100)}% (${quantPUp >= 0.5 ? 'wzrost' : 'spadek'})`
    : undefined;

  const derivedTargetRange =
    Number.isFinite(quantP10) && Number.isFinite(quantP90)
      ? `WTI $${quantP10.toFixed(2)} – $${quantP90.toFixed(2)}${Number.isFinite(quantP50) ? ` (mediana $${quantP50.toFixed(2)})` : ''}`
      : undefined;

  const derivedHorizon = Number.isFinite(quantHorizonDays)
    ? quantHorizonDays === 10
      ? '2 tyg.'
      : `${quantHorizonDays} dni`
    : '24–48h';

  const derivedQuantSummary =
    quantForecastList.length > 0
      ? quantForecastList
          .slice(0, 3)
          .map((fc) => {
            const h = Math.round(parseRawNumber(fc.horizon_days, 1));
            const hLabel = h === 10 ? '2 tyg.' : `${h} dni`;
            const pUp = parseRawNumber(fc.p_up, 0.5);
            const p50 = parseNumber(fc.p50_price, wtiPrice);
            const dirText = pUp >= 0.5 ? `${Math.round(pUp * 100)}% szans na wzrost` : `${Math.round((1 - pUp) * 100)}% szans na spadek`;
            return `${hLabel}: ${dirText}, cel $${p50.toFixed(2)}`;
          })
          .join(' · ')
      : '';

  const rawAiCommentary = String(
    body.aiCommentary ??
      body.ai_commentary ??
      body.commentary ??
      body.gemini_summary ??
      body.message_text ??
      body.text ??
      ''
  ).trim();

  const seenCommentaryLines = new Set<string>();
  const cleanedCommentaryLines = rawAiCommentary
    .split(/\n+/)
    .map((line) => line.replace(/^([•\-*]\s*)?\[[^\]]+\]\s*/g, '$1').trim())
    .filter((line) => {
      if (!line) return false;
      const norm = line.replace(/^[•\-*]\s*/, '').toLowerCase();
      if (seenCommentaryLines.has(norm)) return false;
      seenCommentaryLines.add(norm);
      return true;
    });

  const isOnlyGenericNoise =
    cleanedCommentaryLines.length === 1 &&
    cleanedCommentaryLines[0].toLowerCase().includes('wiadomość rynkowa bez wpływu na ropę');

  const ret5dPct =
    snapshotObj.ret_5d_pct !== undefined ? parseNumber(snapshotObj.ret_5d_pct, NaN) : NaN;
  const fallbackModelCommentaryParts: string[] = [];
  if (derivedQuantSummary) {
    fallbackModelCommentaryParts.push(`• Prognoza modelu Oil Quant: ${derivedQuantSummary}.`);
  }
  if (Number.isFinite(ret5dPct)) {
    const sign5d = ret5dPct > 0 ? '+' : '';
    fallbackModelCommentaryParts.push(
      `• Zmiana WTI za ostatnie 5 sesji: ${sign5d}${ret5dPct.toFixed(2)}%, spread Brent–WTI wynosi $${(brentPrice - wtiPrice).toFixed(2)}.`
    );
  }
  if (isOnlyGenericNoise) {
    fallbackModelCommentaryParts.push(
      '• Przegląd wiadomości nie wykazał dziś pojedynczego silnego impulsu fundamentalnego; kierunek bazuje głównie na sygnale ilościowym.'
    );
  }

  const aiCommentary = (
    !isOnlyGenericNoise && cleanedCommentaryLines.length > 0
      ? cleanedCommentaryLines.join('\n')
      : fallbackModelCommentaryParts.join('\n')
  ).slice(0, 4000);

  const forecastSummary = String(
    forecastObj.summary ??
      body.forecast_summary ??
      body.forecastSummary ??
      body.prediction ??
      (derivedQuantSummary || 'Raport przesłany bezpośrednio z bota Oil Quant.')
  )
    .trim()
    .slice(0, 1000);

  const directionHeadlinePrefix =
    derivedDirection === 'up'
      ? 'Sygnał wzrostowy'
      : derivedDirection === 'down'
        ? 'Sygnał spadkowy'
        : 'Sygnał neutralny';

  const headline = String(
    body.headline ??
      body.title ??
      `${directionHeadlinePrefix} na ropie — Brent $${brentPrice.toFixed(2)} / WTI $${wtiPrice.toFixed(2)}`
  )
    .trim()
    .slice(0, 240);

  const brentHigh = parseNumber(brentObj.high ?? body.brent_high ?? snapshotObj.brent_high, NaN);
  const brentLow = parseNumber(brentObj.low ?? body.brent_low ?? snapshotObj.brent_low, NaN);
  const wtiHigh = parseNumber(wtiObj.high ?? body.wti_high ?? snapshotObj.wti_high, NaN);
  const wtiLow = parseNumber(wtiObj.low ?? body.wti_low ?? snapshotObj.wti_low, NaN);

  const rawBacktest = maybeJsonParse(body.backtest) as Record<string, unknown> | undefined;
  let backtest: BacktestSummary | undefined;
  if (rawBacktest && typeof rawBacktest === 'object' && !Array.isArray(rawBacktest)) {
    const rawPerHorizon = maybeJsonParse(rawBacktest.per_horizon ?? rawBacktest.horizons);
    const entries: Array<Record<string, unknown>> = Array.isArray(rawPerHorizon)
      ? (rawPerHorizon as Array<Record<string, unknown>>)
      : rawPerHorizon && typeof rawPerHorizon === 'object'
        ? Object.values(rawPerHorizon as Record<string, Record<string, unknown>>)
        : [];
    const btHorizons: BacktestHorizonMetrics[] = entries
      .map((entry): BacktestHorizonMetrics | null => {
        const horizonDays = Math.round(parseRawNumber(entry.horizon_days ?? entry.horizonDays, NaN));
        const numPredictions = Math.round(parseRawNumber(entry.num_predictions ?? entry.numPredictions, NaN));
        const dirAccRaw = parseRawNumber(entry.directional_accuracy ?? entry.directionalAccuracyPct, NaN);
        const cov80Raw = parseRawNumber(entry.coverage_80 ?? entry.coverage80Pct, NaN);
        const pinball = parseRawNumber(entry.mean_pinball_loss ?? entry.meanPinballLoss, NaN);
        const sharpe = parseRawNumber(entry.sharpe_ratio ?? entry.sharpeRatio, 0);
        const maxDdRaw = parseRawNumber(entry.max_drawdown ?? entry.maxDrawdownPct, 0);
        const winRateRaw = parseRawNumber(entry.win_rate ?? entry.winRatePct, 0);
        const numTrades = Math.round(parseRawNumber(entry.num_trades ?? entry.numTrades, 0));
        const txCostBps = parseNumber(entry.tx_cost_bps ?? entry.txCostBps, 5);

        if (!Number.isFinite(horizonDays) || !Number.isFinite(numPredictions) || numPredictions <= 0) {
          return null;
        }
        const toPct = (v: number) =>
          Number.isFinite(v) ? Number((Math.abs(v) <= 1 ? v * 100 : v).toFixed(1)) : 0;

        return {
          horizonDays,
          horizonLabel: horizonDays === 10 || horizonDays === 14 ? '2 tyg.' : `${horizonDays} dni`,
          numPredictions,
          directionalAccuracyPct: toPct(dirAccRaw),
          coverage80Pct: toPct(cov80Raw),
          meanPinballLoss: Number.isFinite(pinball) ? Number(pinball.toFixed(4)) : 0,
          sharpeRatio: Number.isFinite(sharpe) ? Number(sharpe.toFixed(2)) : 0,
          maxDrawdownPct: toPct(maxDdRaw),
          winRatePct: toPct(winRateRaw),
          numTrades,
          txCostBps,
        };
      })
      .filter((item): item is BacktestHorizonMetrics => item !== null)
      .sort((a, b) => a.horizonDays - b.horizonDays);

    if (btHorizons.length > 0) {
      const asOfStr = typeof rawBacktest.as_of === 'string' && rawBacktest.as_of.trim()
        ? rawBacktest.as_of.trim()
        : reportDate;
      const trainWin = Math.round(parseRawNumber(rawBacktest.train_window_days, NaN));
      const purgeDays = Math.round(parseRawNumber(rawBacktest.purge_days, NaN));
      const txBps = parseNumber(rawBacktest.tx_cost_bps, NaN);
      backtest = {
        asOf: asOfStr,
        ...(Number.isFinite(trainWin) ? { trainWindowDays: trainWin } : {}),
        ...(Number.isFinite(purgeDays) ? { purgeDays } : {}),
        ...(Number.isFinite(txBps) ? { txCostBps: txBps } : {}),
        horizons: btHorizons,
      };
    }
  }

  return {
    id: `bot-${reportDate}-${crypto.randomBytes(3).toString('hex')}`,
    reportDate,
    createdAt: new Date().toISOString(),
    source: 'telegram-bot',
    headline,
    brent: {
      price: brentPrice,
      changeUsd: brentChangeUsd,
      changePct: brentChangePct,
      ...(Number.isFinite(brentHigh) ? { high: brentHigh } : {}),
      ...(Number.isFinite(brentLow) ? { low: brentLow } : {}),
    },
    wti: {
      price: wtiPrice,
      changeUsd: wtiChangeUsd,
      changePct: wtiChangePct,
      ...(Number.isFinite(wtiHigh) ? { high: wtiHigh } : {}),
      ...(Number.isFinite(wtiLow) ? { low: wtiLow } : {}),
    },
    spread: Number((brentPrice - wtiPrice).toFixed(2)),
    forecast: {
      direction:
        forecastObj.direction ?? body.forecast_direction ?? body.forecastDirection
          ? parseDirection(forecastObj.direction ?? body.forecast_direction ?? body.forecastDirection)
          : derivedDirection,
      confidence:
        forecastObj.confidence || body.forecast_confidence
          ? String(forecastObj.confidence ?? body.forecast_confidence)
          : derivedConfidence,
      targetRange:
        forecastObj.targetRange || body.target_range
          ? String(forecastObj.targetRange ?? body.target_range)
          : derivedTargetRange,
      horizon: forecastObj.horizon ? String(forecastObj.horizon) : derivedHorizon,
      summary: forecastSummary,
      newsDrivers,
      ...(horizons.length > 0 ? { horizons } : {}),
      ...(Object.keys(macro).length > 0 ? { macro } : {}),
      ...(analogs.length > 0 ? { analogs } : {}),
    },
    aiCommentary:
      aiCommentary ||
      'Bot przekazał notowania bez dodatkowego komentarza tekstowego. Możesz dołączyć pole aiCommentary w następnym wywołaniu webhooka.',
    chart: {
      imageUrl,
      caption:
        typeof chartObj.caption === 'string' && chartObj.caption.trim()
          ? chartObj.caption.trim().slice(0, 200)
          : `Wykres modelu Oil Quant (${reportDate})`,
      series: series && series.length >= 2 ? series : undefined,
    },
    ...(backtest ? { backtest } : {}),
  };
}

async function requireWebhookAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const { token } = await getActiveWebhookToken();
    if (!token) {
      res.status(503).json({
        error: 'Odbiór webhooków jest wyłączony: brak skonfigurowanego WEBHOOK_SECRET na serwerze.',
      });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerToken = String(req.headers['x-webhook-token'] || '').trim();
    const providedToken = bearerToken || headerToken;

    if (!providedToken || !timingSafeTokenEquals(providedToken, token)) {
      res.status(401).json({
        error:
          'Nieprawidłowy lub brakujący token autoryzacyjny. Przekaż nagłówek Authorization: Bearer <TOKEN>.',
      });
      return;
    }

    next();
  } catch (error) {
    console.error('Webhook auth middleware error:', error);
    res.status(500).json({ error: 'Błąd weryfikacji autoryzacji.' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Defense-in-depth HTTP security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com",
          "img-src 'self' data: https:",
          "connect-src 'self'",
          "frame-ancestors 'none'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ')
      );
    }
    next();
  });

  const reportsLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });
  const uploadsLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });
  const webhookLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });

  // Tight default body limits; larger payload limit is scoped exclusively to authenticated webhook calls
  const defaultJsonParser = express.json({ limit: '100kb' });
  const webhookJsonParser = express.json({ limit: '10mb' });
  const webhookUrlEncodedParser = express.urlencoded({ extended: true, limit: '10mb' });

  // Serve uploaded chart images safely (strict allowlist + sandbox CSP + GitHub write-through cache)
  app.get('/api/uploads/:filename', uploadsLimiter, async (req, res) => {
    try {
      const filename = String(req.params.filename || '');
      if (!isSafeChartFilename(filename)) {
        res.status(404).json({ error: 'Nie znaleziono pliku wykresu.' });
        return;
      }
      const fullPath = await ensureLocalChartFile(filename);
      if (!fullPath) {
        res.status(404).json({ error: 'Nie znaleziono pliku wykresu.' });
        return;
      }
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.sendFile(fullPath, { dotfiles: 'deny' });
    } catch (error) {
      console.error('Failed to serve chart upload:', error);
      res.status(500).json({ error: 'Nie udało się wczytać wykresu.' });
    }
  });

  // Lightweight health check for keep-alive pings
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // List all briefings + latest walk-forward backtest calibration summary
  app.get('/api/reports', reportsLimiter, async (_req, res) => {
    try {
      const payload = await listReportsWithMeta();
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Failed to list reports:', error);
      res.status(500).json({ error: 'Nie udało się odczytać zapisanych raportów.' });
    }
  });

  // Main webhook receiver (auth & rate-limit run strictly BEFORE body/multipart parsing)
  app.post(
    '/api/webhook/report',
    webhookLimiter,
    requireWebhookAuth,
    webhookJsonParser,
    webhookUrlEncodedParser,
    upload.fields([
      { name: 'chart', maxCount: 1 },
      { name: 'image', maxCount: 1 },
      { name: 'photo', maxCount: 1 },
      { name: 'file', maxCount: 1 },
    ]),
    async (req, res, next) => {
      try {
        const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
        const uploadedFile =
          filesMap?.chart?.[0] ||
          filesMap?.image?.[0] ||
          filesMap?.photo?.[0] ||
          filesMap?.file?.[0];

        const report = await normalizeWebhookPayload(
          (req.body ?? {}) as Record<string, unknown>,
          uploadedFile
        );
        const saved = await upsertReport(report);
        res.setHeader('Cache-Control', 'no-store');
        res.status(201).json({ ok: true, report: saved });
      } catch (error) {
        if (error instanceof ValidationError) {
          res.status(400).json({ error: error.message });
          return;
        }
        next(error);
      }
    }
  );

  // Unknown API routes return JSON 404 rather than SPA HTML
  app.use('/api', defaultJsonParser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'Nie znaleziono zasobu API.' });
  });

  // Centralized JSON error handler for Multer, body-parser, and unexpected route errors
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err instanceof multer.MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        res.status(status).json({ error: 'Nieprawidłowy lub zbyt duży plik załącznika.' });
        return;
      }
      if (
        err &&
        typeof err === 'object' &&
        'type' in err &&
        (err as { type?: string }).type === 'entity.too.large'
      ) {
        res.status(413).json({ error: 'Przekroczono maksymalny rozmiar żądania.' });
        return;
      }
      if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
        res.status(400).json({ error: 'Nieprawidłowy format JSON w treści żądania.' });
        return;
      }
      console.error('Unhandled server error:', err);
      res.status(500).json({ error: 'Wewnętrzny błąd serwera.' });
    }
  );

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RopaBrief server listening on http://0.0.0.0:${PORT}`);

    const externalUrl = (process.env.RENDER_EXTERNAL_URL || process.env.APP_URL || '').trim().replace(/\/$/, '');
    if (isProduction && externalUrl && externalUrl.startsWith('https://')) {
      setInterval(() => {
        fetch(`${externalUrl}/api/health`, { signal: AbortSignal.timeout(10_000) }).catch(() => {});
      }, 13 * 60 * 1000);
    }
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ChartPoint,
  DailyReport,
  ForecastDirection,
  GroundingSource,
  NewsDriver,
  NewsImpact,
} from '../src/types.ts';
import { saveGeneratedSvgChart } from './store.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Brak klucza GEMINI_API_KEY po stronie serwera. Skonfiguruj klucz w panelu Settings > Secrets lub prześlij raport przez webhook ze swojego bota.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractJsonObject(text: string): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Model nie zwrócił poprawnej struktury JSON z danymi rynkowymi.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Number(n.toFixed(2)) : fallback;
}

function normalizeDirection(value: unknown): ForecastDirection {
  const v = String(value ?? '').toLowerCase();
  if (v.includes('up') || v.includes('wzrost') || v.includes('bull')) return 'up';
  if (v.includes('down') || v.includes('spadek') || v.includes('bear')) return 'down';
  return 'neutral';
}

function normalizeImpact(value: unknown): NewsImpact {
  const v = String(value ?? '').toLowerCase();
  if (v.includes('bull') || v.includes('wzrost') || v.includes('up')) return 'bullish';
  if (v.includes('bear') || v.includes('spadek') || v.includes('down')) return 'bearish';
  return 'neutral';
}

function synthesizeIntradaySeries(brentClose: number, brentChange: number, wtiClose: number, wtiChange: number): ChartPoint[] {
  const brentOpen = brentClose - brentChange;
  const wtiOpen = wtiClose - wtiChange;
  const labels = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];
  const curve = [0, 0.18, 0.12, 0.48, 0.72, 0.91, 1];
  return labels.map((label, i) => ({
    label,
    brent: Number((brentOpen + brentChange * curve[i]).toFixed(2)),
    wti: Number((wtiOpen + wtiChange * curve[i]).toFixed(2)),
  }));
}

export async function generateLiveBriefingWithGemini(): Promise<DailyReport> {
  const ai = getAiClient();
  const todayIso = new Date().toISOString().slice(0, 10);

  const prompt = `Wyszukaj najnowsze dzisiejsze (${todayIso}) notowania ropy Brent Crude i WTI Crude (w USD za baryłkę) oraz 3 najważniejsze dzisiejsze wiadomości wpływające na ceny ropy (OPEC+, zapasy EIA/API, geopolityka, popyt).

Zwróć odpowiedź WYŁĄCZNIE jako pojedynczy blok JSON w języku polskim o dokładnie następującej strukturze:
{
  "reportDate": "${todayIso}",
  "headline": "Krótki, konkretny nagłówek dnia (max 14 słów)",
  "brent": { "price": 74.50, "changeUsd": 0.85, "changePct": 1.15, "high": 75.10, "low": 73.60 },
  "wti": { "price": 70.60, "changeUsd": 0.72, "changePct": 1.03, "high": 71.15, "low": 69.80 },
  "forecast": {
    "direction": "up | down | neutral",
    "confidence": "np. Umiarkowanie wysoka (65%)",
    "targetRange": "np. Brent 74.80 – 76.20 USD",
    "horizon": "24–48h",
    "summary": "2 zwięzłe zdania z prognozą kierunku na podstawie dzisiejszych newsów.",
    "newsDrivers": [
      { "title": "Konkretny nagłówek newsa po polsku", "impact": "bullish | bearish | neutral", "source": "Nazwa źródła" }
    ]
  },
  "aiCommentary": "Zwięzły, konkretny poranny komentarz rynkowy po polsku (1 akapit wprowadzenia + 3 punkty zaczynające się od '• ')."
}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      systemInstruction:
        'Jesteś analitykiem rynku surowców energetycznych (Brent, WTI). Zawsze opieraj się na aktualnych wynikach wyszukiwania Google i odpowiadaj czystym, poprawnym JSON-em po polsku bez dodatkowego wstępu.',
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('Gemini API zwróciło pustą odpowiedź.');
  }

  const parsed = extractJsonObject(text);

  const rawBrent = (parsed.brent ?? {}) as Record<string, unknown>;
  const rawWti = (parsed.wti ?? {}) as Record<string, unknown>;
  const rawForecast = (parsed.forecast ?? {}) as Record<string, unknown>;

  const brentPrice = num(rawBrent.price, 74.5);
  const brentChangeUsd = num(rawBrent.changeUsd, 0);
  const brentChangePct = num(
    rawBrent.changePct,
    brentPrice > 0 ? Number(((brentChangeUsd / brentPrice) * 100).toFixed(2)) : 0
  );

  const wtiPrice = num(rawWti.price, 70.6);
  const wtiChangeUsd = num(rawWti.changeUsd, 0);
  const wtiChangePct = num(
    rawWti.changePct,
    wtiPrice > 0 ? Number(((wtiChangeUsd / wtiPrice) * 100).toFixed(2)) : 0
  );

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const groundingSources: GroundingSource[] = [];
  const seenUris = new Set<string>();
  for (const chunk of chunks) {
    const web = chunk.web;
    if (web?.uri && !seenUris.has(web.uri)) {
      seenUris.add(web.uri);
      groundingSources.push({
        title: web.title || new URL(web.uri).hostname,
        uri: web.uri,
      });
    }
  }

  const rawDrivers = Array.isArray(rawForecast.newsDrivers) ? rawForecast.newsDrivers : [];
  const newsDrivers: NewsDriver[] = rawDrivers
    .map((item, idx) => {
      const obj = item as Record<string, unknown>;
      return {
        title: String(obj.title ?? '').trim(),
        impact: normalizeImpact(obj.impact),
        source: obj.source ? String(obj.source) : groundingSources[idx]?.title,
        url: obj.url ? String(obj.url) : groundingSources[idx]?.uri,
      };
    })
    .filter((d) => d.title.length > 0);

  const reportDate =
    typeof parsed.reportDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.reportDate)
      ? parsed.reportDate
      : todayIso;

  const series = synthesizeIntradaySeries(brentPrice, brentChangeUsd, wtiPrice, wtiChangeUsd);
  const chartUrl = await saveGeneratedSvgChart(reportDate, series, brentPrice, wtiPrice);

  const report: DailyReport = {
    id: `live-${reportDate}-${crypto.randomBytes(3).toString('hex')}`,
    reportDate,
    createdAt: new Date().toISOString(),
    source: 'gemini-live',
    headline:
      typeof parsed.headline === 'string' && parsed.headline.trim().length > 0
        ? parsed.headline.trim()
        : `Aktualny briefing Brent ($${brentPrice.toFixed(2)}) i WTI ($${wtiPrice.toFixed(2)})`,
    brent: {
      price: brentPrice,
      changeUsd: brentChangeUsd,
      changePct: brentChangePct,
      high: rawBrent.high !== undefined ? num(rawBrent.high, brentPrice) : undefined,
      low: rawBrent.low !== undefined ? num(rawBrent.low, brentPrice) : undefined,
    },
    wti: {
      price: wtiPrice,
      changeUsd: wtiChangeUsd,
      changePct: wtiChangePct,
      high: rawWti.high !== undefined ? num(rawWti.high, wtiPrice) : undefined,
      low: rawWti.low !== undefined ? num(rawWti.low, wtiPrice) : undefined,
    },
    spread: Number((brentPrice - wtiPrice).toFixed(2)),
    forecast: {
      direction: normalizeDirection(rawForecast.direction),
      confidence: rawForecast.confidence ? String(rawForecast.confidence) : undefined,
      targetRange: rawForecast.targetRange ? String(rawForecast.targetRange) : undefined,
      horizon: rawForecast.horizon ? String(rawForecast.horizon) : '24–48h',
      summary:
        typeof rawForecast.summary === 'string' && rawForecast.summary.trim().length > 0
          ? rawForecast.summary.trim()
          : 'Prognoza krótkoterminowa wygenerowana na podstawie bieżących doniesień rynkowych.',
      newsDrivers,
    },
    aiCommentary:
      typeof parsed.aiCommentary === 'string' && parsed.aiCommentary.trim().length > 0
        ? parsed.aiCommentary.trim()
        : 'Brak szczegółowego komentarza w odpowiedzi modelu.',
    chart: {
      imageUrl: chartUrl,
      caption: `Wykres bieżącej sesji Brent / WTI (${reportDate})`,
      series,
    },
    groundingSources: groundingSources.length > 0 ? groundingSources : undefined,
  };

  return report;
}

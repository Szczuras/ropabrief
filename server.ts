import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import type {
  ChartPoint,
  DailyReport,
  ForecastDirection,
  NewsDriver,
  NewsImpact,
} from './src/types.ts';
import { generateLiveBriefingWithGemini } from './server/gemini.ts';
import {
  clearDemoReports,
  deleteReport,
  getActiveWebhookToken,
  getUploadsDir,
  listReports,
  rotateWebhookToken,
  saveBase64ChartImage,
  saveGeneratedSvgChart,
  upsertReport,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const uploadsDir = getUploadsDir();
fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext) ? ext : '.png';
    cb(null, `bot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
});

function parseNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Number(value.toFixed(2));
  if (typeof value === 'string') {
    const cleaned = value.replace(',', '.').replace(/[^\d.-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return Number(parsed.toFixed(2));
  }
  return fallback;
}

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

function getBaseUrl(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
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
    throw new Error(
      'Wymagane są poprawne ceny Brent i WTI (np. brent.price i wti.price, lub spot_price i market_snapshot.brent_price).'
    );
  }

  const brentChangeUsd = parseNumber(
    brentObj.changeUsd ?? brentObj.change_usd ?? body.brent_change_usd ?? body.brentChangeUsd ?? snapshotObj.brent_change_usd,
    0
  );
  const brentChangePct = parseNumber(
    brentObj.changePct ?? brentObj.change_pct ?? body.brent_change_pct ?? body.brentChangePct ?? snapshotObj.brent_change_pct,
    brentPrice > 0 ? Number(((brentChangeUsd / brentPrice) * 100).toFixed(2)) : 0
  );

  const snapshotRet1d =
    snapshotObj.ret_1d !== undefined ? parseNumber(snapshotObj.ret_1d, NaN) : NaN;
  const derivedWtiChangeUsd = Number.isFinite(snapshotRet1d)
    ? Number((wtiPrice * snapshotRet1d).toFixed(2))
    : 0;

  const wtiChangeUsd = parseNumber(
    wtiObj.changeUsd ?? wtiObj.change_usd ?? body.wti_change_usd ?? body.wtiChangeUsd ?? snapshotObj.wti_change_usd,
    derivedWtiChangeUsd
  );
  const wtiChangePct = parseNumber(
    wtiObj.changePct ?? wtiObj.change_pct ?? body.wti_change_pct ?? body.wtiChangePct,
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
  const newsDrivers: NewsDriver[] = Array.isArray(rawDrivers)
    ? rawDrivers
        .map((entry) => {
          if (typeof entry === 'string') {
            return { title: entry.trim(), impact: 'neutral' as NewsImpact };
          }
          const obj = entry as Record<string, unknown>;
          const reasonStr = typeof obj.reason === 'string' ? obj.reason.replace(/^\[keyword-fallback\]\s*/i, '').trim() : '';
          const reasonTitle = reasonStr.includes(' — ') ? reasonStr.split(' — ', 1)[0].trim() : '';
          return {
            title: String(obj.title ?? obj.headline ?? (reasonTitle || obj.text) ?? '').trim(),
            impact: parseImpact(obj.impact ?? obj.oil_impact ?? obj.sentiment),
            source: obj.source ? String(obj.source) : undefined,
            url: obj.url ? String(obj.url) : undefined,
          };
        })
        .filter((item) => item.title.length > 0)
    : [];

  const rawSeries = maybeJsonParse(chartObj.series ?? body.series ?? body.chartSeries);
  const series: ChartPoint[] | undefined = Array.isArray(rawSeries)
    ? rawSeries
        .map((pt) => {
          const obj = pt as Record<string, unknown>;
          return {
            label: String(obj.label ?? obj.time ?? obj.date ?? ''),
            brent: parseNumber(obj.brent, NaN),
            wti: parseNumber(obj.wti, NaN),
          };
        })
        .filter((pt) => pt.label && Number.isFinite(pt.brent) && Number.isFinite(pt.wti))
    : undefined;

  let imageUrl: string | undefined;
  if (uploadedFile) {
    imageUrl = `/api/uploads/${uploadedFile.filename}`;
  } else {
    const base64Input =
      (typeof chartObj.imageBase64 === 'string' && chartObj.imageBase64) ||
      (typeof chartObj.imageDataUrl === 'string' && chartObj.imageDataUrl) ||
      (typeof body.chart_base64 === 'string' && body.chart_base64) ||
      (typeof body.chartBase64 === 'string' && body.chartBase64) ||
      (typeof body.chartImageBase64 === 'string' && body.chartImageBase64);

    if (base64Input) {
      imageUrl = await saveBase64ChartImage(base64Input);
    } else if (typeof chartObj.imageUrl === 'string' && chartObj.imageUrl.trim()) {
      imageUrl = chartObj.imageUrl.trim();
    } else if (typeof body.chart_url === 'string' && body.chart_url.trim()) {
      imageUrl = body.chart_url.trim();
    } else if (series && series.length >= 2) {
      imageUrl = await saveGeneratedSvgChart(reportDate, series, brentPrice, wtiPrice);
    }
  }

  const quantPUp = primaryQuantFc ? parseNumber(primaryQuantFc.p_up, NaN) : NaN;
  const quantP10 = primaryQuantFc ? parseNumber(primaryQuantFc.p10_price, NaN) : NaN;
  const quantP50 = primaryQuantFc ? parseNumber(primaryQuantFc.p50_price, NaN) : NaN;
  const quantP90 = primaryQuantFc ? parseNumber(primaryQuantFc.p90_price, NaN) : NaN;
  const quantHorizonDays = primaryQuantFc ? parseNumber(primaryQuantFc.horizon_days, NaN) : NaN;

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

  const derivedHorizon = Number.isFinite(quantHorizonDays) ? `${quantHorizonDays}d` : '24–48h';

  const derivedQuantSummary =
    quantForecastList.length > 0
      ? quantForecastList
          .slice(0, 3)
          .map((fc) => {
            const h = parseNumber(fc.horizon_days, 1);
            const pUp = parseNumber(fc.p_up, 0.5);
            const p50 = parseNumber(fc.p50_price, wtiPrice);
            const dirText = pUp >= 0.5 ? `${Math.round(pUp * 100)}% szans na wzrost` : `${Math.round((1 - pUp) * 100)}% szans na spadek`;
            return `${h}d: ${dirText}, cel $${p50.toFixed(2)}`;
          })
          .join(' · ')
      : '';

  const aiCommentary = String(
    body.aiCommentary ??
      body.ai_commentary ??
      body.commentary ??
      body.gemini_summary ??
      body.message_text ??
      body.text ??
      ''
  ).trim();

  const forecastSummary = String(
    forecastObj.summary ??
      body.forecast_summary ??
      body.forecastSummary ??
      body.prediction ??
      (derivedQuantSummary || 'Raport przesłany bezpośrednio z bota Telegram.')
  ).trim();

  const headline = String(
    body.headline ??
      body.title ??
      `Raport Oil Quant: Brent $${brentPrice.toFixed(2)} / WTI $${wtiPrice.toFixed(2)}`
  ).trim();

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
      high: brentObj.high !== undefined ? parseNumber(brentObj.high, brentPrice) : undefined,
      low: brentObj.low !== undefined ? parseNumber(brentObj.low, brentPrice) : undefined,
    },
    wti: {
      price: wtiPrice,
      changeUsd: wtiChangeUsd,
      changePct: wtiChangePct,
      high: wtiObj.high !== undefined ? parseNumber(wtiObj.high, wtiPrice) : undefined,
      low: wtiObj.low !== undefined ? parseNumber(wtiObj.low, wtiPrice) : undefined,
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
    },
    aiCommentary:
      aiCommentary ||
      'Bot przekazał notowania bez dodatkowego komentarza tekstowego. Możesz dołączyć pole aiCommentary w następnym wywołaniu webhooka.',
    chart: {
      imageUrl,
      caption:
        typeof chartObj.caption === 'string' && chartObj.caption.trim()
          ? chartObj.caption.trim()
          : `Wykres z bota Telegram (${reportDate})`,
      series: series && series.length >= 2 ? series : undefined,
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true, limit: '12mb' }));

  // Serve uploaded chart images safely
  app.get('/api/uploads/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const fullPath = path.join(uploadsDir, safeName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Nie znaleziono pliku wykresu.' });
      return;
    }
    res.sendFile(fullPath);
  });

  // List all briefings
  app.get('/api/reports', async (_req, res) => {
    try {
      const reports = await listReports();
      res.json({ reports });
    } catch (error) {
      console.error('Failed to list reports:', error);
      res.status(500).json({ error: 'Nie udało się odczytać zapisanych raportów.' });
    }
  });

  // Webhook configuration details for the user's Telegram bot
  app.get('/api/webhook/config', async (req, res) => {
    try {
      const [{ token, isEnvManaged }, reports] = await Promise.all([
        getActiveWebhookToken(),
        listReports(),
      ]);
      const botReports = reports.filter((r) => r.source === 'telegram-bot');
      res.json({
        webhookUrl: `${getBaseUrl(req)}/api/webhook/report`,
        token,
        isEnvManaged,
        totalReports: reports.length,
        lastReceivedAt: botReports[0]?.createdAt ?? null,
      });
    } catch (error) {
      console.error('Failed to read webhook config:', error);
      res.status(500).json({ error: 'Nie udało się pobrać konfiguracji webhooka.' });
    }
  });

  // Rotate webhook bearer token
  app.post('/api/webhook/rotate-token', async (_req, res) => {
    try {
      const result = await rotateWebhookToken();
      res.json(result);
    } catch (error) {
      console.error('Failed to rotate webhook token:', error);
      res.status(500).json({ error: 'Nie udało się wygenerować nowego tokenu.' });
    }
  });

  // Main webhook receiver for the user's Telegram bot (JSON or multipart/form-data)
  app.post(
    '/api/webhook/report',
    upload.fields([
      { name: 'chart', maxCount: 1 },
      { name: 'image', maxCount: 1 },
      { name: 'photo', maxCount: 1 },
      { name: 'file', maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const { token } = await getActiveWebhookToken();
        const authHeader = req.headers.authorization || '';
        const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const headerToken = String(req.headers['x-webhook-token'] || '').trim();
        const providedToken = bearerToken || headerToken;

        if (!providedToken || providedToken !== token) {
          res.status(401).json({
            error:
              'Nieprawidłowy lub brakujący token autoryzacyjny. Przekaż nagłówek Authorization: Bearer <TOKEN>.',
          });
          return;
        }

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
        res.status(201).json({ ok: true, report: saved });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Błąd przetwarzania danych webhooka.';
        res.status(400).json({ error: message });
      }
    }
  );

  // One-click webhook simulator from the Integration view
  app.post('/api/webhook/test', async (_req, res) => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const jitter = Number(((Math.random() - 0.45) * 1.1).toFixed(2));
      const brentPrice = Number((75.1 + jitter).toFixed(2));
      const wtiPrice = Number((71.2 + jitter * 0.92).toFixed(2));
      const brentChangeUsd = Number((0.65 + jitter * 0.5).toFixed(2));
      const wtiChangeUsd = Number((0.58 + jitter * 0.45).toFixed(2));
      const direction: ForecastDirection =
        brentChangeUsd > 0.2 ? 'up' : brentChangeUsd < -0.2 ? 'down' : 'neutral';

      const series: ChartPoint[] = [
        { label: '08:00', brent: Number((brentPrice - brentChangeUsd).toFixed(2)), wti: Number((wtiPrice - wtiChangeUsd).toFixed(2)) },
        { label: '10:00', brent: Number((brentPrice - brentChangeUsd * 0.7).toFixed(2)), wti: Number((wtiPrice - wtiChangeUsd * 0.72).toFixed(2)) },
        { label: '12:00', brent: Number((brentPrice - brentChangeUsd * 0.45).toFixed(2)), wti: Number((wtiPrice - wtiChangeUsd * 0.4).toFixed(2)) },
        { label: '14:00', brent: Number((brentPrice - brentChangeUsd * 0.25).toFixed(2)), wti: Number((wtiPrice - wtiChangeUsd * 0.2).toFixed(2)) },
        { label: '16:00', brent: Number((brentPrice - brentChangeUsd * 0.08).toFixed(2)), wti: Number((wtiPrice - wtiChangeUsd * 0.05).toFixed(2)) },
        { label: '18:00', brent: brentPrice, wti: wtiPrice },
      ];

      const chartUrl = await saveGeneratedSvgChart(today, series, brentPrice, wtiPrice);

      const report: DailyReport = {
        id: `bot-${today}-${crypto.randomBytes(3).toString('hex')}`,
        reportDate: today,
        createdAt: new Date().toISOString(),
        source: 'telegram-bot',
        headline:
          direction === 'up'
            ? 'Test webhooka: Brent i WTI zyskują po impulsie popytowym z raportu bota'
            : direction === 'down'
              ? 'Test webhooka: Cofnięcie Brent i WTI po realizacji zysków na sesji'
              : 'Test webhooka: Stabilizacja Brent i WTI w wąskim kanale przed danymi',
        brent: {
          price: brentPrice,
          changeUsd: brentChangeUsd,
          changePct: Number(((brentChangeUsd / brentPrice) * 100).toFixed(2)),
          high: Number((brentPrice + 0.45).toFixed(2)),
          low: Number((brentPrice - 0.62).toFixed(2)),
        },
        wti: {
          price: wtiPrice,
          changeUsd: wtiChangeUsd,
          changePct: Number(((wtiChangeUsd / wtiPrice) * 100).toFixed(2)),
          high: Number((wtiPrice + 0.41).toFixed(2)),
          low: Number((wtiPrice - 0.58).toFixed(2)),
        },
        spread: Number((brentPrice - wtiPrice).toFixed(2)),
        forecast: {
          direction,
          confidence: 'Wysoka (71%)',
          targetRange: `Brent ${(brentPrice + 0.4).toFixed(2)} – ${(brentPrice + 1.35).toFixed(2)} USD`,
          horizon: '24–48h',
          summary:
            'Przykładowa prognoza dostarczona przez symulator webhooka bota Telegram. Po podłączeniu Twojego skryptu w tym miejscu pojawią się Twoje własne predykcje i nagłówki.',
          newsDrivers: [
            {
              title: 'Odczyt zapasów ropy potwierdza zacieśnienie podaży fizycznej w USA',
              impact: direction === 'down' ? 'bearish' : 'bullish',
              source: 'Webhook Test (Bot)',
            },
            {
              title: 'Spread Brent–WTI stabilny w pobliżu 3,90 USD/bbl — brak zaburzeń arbitrażu',
              impact: 'neutral',
              source: 'ICE / NYMEX',
            },
          ],
        },
        aiCommentary:
          'Ten raport został zapisany dokładnie tą samą ścieżką, z której skorzysta Twój bot na Telegramie.\n\n• Wykres: Zapisany jako grafika na serwerze i wyświetlany w pełnej rozdzielczości w sekcji wykresu.\n• Komentarz AI: Zachowuje akapity oraz wypunktowania przesłane bezpośrednio z Gemini API w Twoim bocie.\n• Archiwum: Raport natychmiast trafił na początek historii i zaktualizował krzywą trendu.',
        chart: {
          imageUrl: chartUrl,
          caption: `Wykres testowy z symulacji bota (${today})`,
          series,
        },
      };

      const saved = await upsertReport(report);
      res.status(201).json({ ok: true, report: saved });
    } catch (error) {
      console.error('Webhook test failed:', error);
      res.status(500).json({ error: 'Nie udało się wykonać testowej wysyłki webhooka.' });
    }
  });

  // Optional on-demand live briefing powered by Gemini + Google Search grounding
  app.post('/api/reports/generate-live', async (_req, res) => {
    try {
      const report = await generateLiveBriefingWithGemini();
      const saved = await upsertReport(report);
      res.status(201).json({ ok: true, report: saved });
    } catch (error) {
      console.error('Gemini live briefing generation failed:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'Nie udało się wygenerować aktualnego briefingu przez Gemini API.';
      res.status(502).json({ error: message });
    }
  });

  // Delete a single report
  app.delete('/api/reports/:id', async (req, res) => {
    try {
      const removed = await deleteReport(req.params.id);
      if (!removed) {
        res.status(404).json({ error: 'Nie znaleziono raportu o podanym identyfikatorze.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to delete report:', error);
      res.status(500).json({ error: 'Nie udało się usunąć raportu.' });
    }
  });

  // Clear seeded demo reports
  app.post('/api/reports/clear-demo', async (_req, res) => {
    try {
      const removedCount = await clearDemoReports();
      res.json({ ok: true, removedCount });
    } catch (error) {
      console.error('Failed to clear demo reports:', error);
      res.status(500).json({ error: 'Nie udało się usunąć raportów przykładowych.' });
    }
  });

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
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

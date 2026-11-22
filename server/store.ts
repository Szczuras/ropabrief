import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BacktestSummary,
  ChartPoint,
  DailyReport,
  ForecastDirection,
  NewsDriver,
  QuantHorizonForecast,
} from '../src/types.ts';

interface StoreSchema {
  webhookToken: string;
  reports: DailyReport[];
  latestBacktest?: BacktestSummary;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

export function getUploadsDir(): string {
  return UPLOADS_DIR;
}

function buildBotStyleChartSvg(
  reportDate: string,
  series: ChartPoint[],
  brentPrice: number,
  wtiPrice: number
): string {
  const width = 920;
  const height = 420;
  const padLeft = 68;
  const padRight = 32;
  const padTop = 58;
  const padBottom = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allVals = series.flatMap((p) => [p.brent, p.wti]);
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const margin = Math.max(0.6, (rawMax - rawMin) * 0.18);
  const minY = Math.floor((rawMin - margin) * 2) / 2;
  const maxY = Math.ceil((rawMax + margin) * 2) / 2;
  const spanY = Math.max(0.5, maxY - minY);

  const xAt = (i: number) =>
    padLeft + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
  const yAt = (val: number) => padTop + ((maxY - val) / spanY) * plotH;

  const brentPath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.brent).toFixed(1)}`)
    .join(' ');
  const wtiPath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.wti).toFixed(1)}`)
    .join(' ');

  const areaPath =
    `${brentPath} L ${xAt(series.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
    `L ${xAt(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const gridLines = 5;
  const gridSvg = Array.from({ length: gridLines + 1 }, (_, idx) => {
    const val = minY + (spanY * idx) / gridLines;
    const y = yAt(val);
    return `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#E5E7EB" stroke-width="1" stroke-dasharray="4 4" />
      <text x="${padLeft - 12}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#6B7280" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12">$${val.toFixed(1)}</text>
    `;
  }).join('');

  const xLabelsSvg = series
    .map((p, i) => {
      if (series.length > 8 && i % 2 !== 0 && i !== series.length - 1) return '';
      return `<text x="${xAt(i).toFixed(1)}" y="${height - 20}" text-anchor="middle" fill="#6B7280" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12">${p.label}</text>`;
    })
    .join('');

  const lastIdx = series.length - 1;
  const lastBrentX = xAt(lastIdx).toFixed(1);
  const lastBrentY = yAt(series[lastIdx].brent).toFixed(1);
  const lastWtiX = xAt(lastIdx).toFixed(1);
  const lastWtiY = yAt(series[lastIdx].wti).toFixed(1);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <linearGradient id="brentFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0F172A" stop-opacity="0.12" />
      <stop offset="100%" stop-color="#0F172A" stop-opacity="0.0" />
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="#FFFFFF" />
  <text x="${padLeft}" y="30" fill="#111827" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700">Brent vs WTI — Przebieg sesji (${reportDate})</text>
  <g transform="translate(${width - 285}, 18)">
    <line x1="0" y1="7" x2="18" y2="7" stroke="#0F172A" stroke-width="3" stroke-linecap="round" />
    <text x="24" y="11" fill="#111827" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="600">Brent $${brentPrice.toFixed(2)}</text>
    <line x1="138" y1="7" x2="156" y2="7" stroke="#B45309" stroke-width="3" stroke-linecap="round" />
    <text x="162" y="11" fill="#92400E" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="600">WTI $${wtiPrice.toFixed(2)}</text>
  </g>
  ${gridSvg}
  <path d="${areaPath}" fill="url(#brentFill)" />
  <path d="${brentPath}" fill="none" stroke="#0F172A" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" />
  <path d="${wtiPath}" fill="none" stroke="#B45309" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
  <circle cx="${lastBrentX}" cy="${lastBrentY}" r="5" fill="#0F172A" stroke="#FFFFFF" stroke-width="2" />
  <circle cx="${lastWtiX}" cy="${lastWtiY}" r="5" fill="#B45309" stroke="#FFFFFF" stroke-width="2" />
  ${xLabelsSvg}
</svg>`;
}

let initPromise: Promise<StoreSchema> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

const GITHUB_REPO = (process.env.GITHUB_REPO || 'Szczuras/ropabrief').trim();
const GITHUB_DATA_BRANCH = (process.env.GITHUB_DATA_BRANCH || 'report-data').trim();
const GITHUB_STORE_FILE = 'store.json';
const GITHUB_CHARTS_DIR = 'charts';
const inflightChartFetches = new Map<string, Promise<string | null>>();

function getGithubToken(): string {
  return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RopaBrief-Store',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function fetchRemoteStore(): Promise<StoreSchema | null> {
  const token = getGithubToken();
  if (!token || !GITHUB_REPO) return null;

  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_STORE_FILE}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`;
    const res = await fetch(url, { headers: githubHeaders(token) });
    if (!res.ok) return null;

    const data = (await res.json()) as { content?: string; encoding?: string };
    if (!data.content) return null;

    const raw = Buffer.from(data.content.replace(/\s+/g, ''), 'base64').toString('utf-8');
    const parsed = JSON.parse(raw) as StoreSchema;
    if (parsed && Array.isArray(parsed.reports) && typeof parsed.webhookToken === 'string') {
      return parsed;
    }
  } catch (err) {
    console.warn('Failed to fetch remote store from GitHub:', err);
  }
  return null;
}

async function ensureRemoteBranch(token: string): Promise<boolean> {
  try {
    const branchRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/git/ref/heads/${encodeURIComponent(GITHUB_DATA_BRANCH)}`,
      { headers: githubHeaders(token) }
    );
    if (branchRes.ok) return true;

    const repoRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}`, {
      headers: githubHeaders(token),
    });
    if (!repoRes.ok) return false;
    const repoInfo = (await repoRes.json()) as { default_branch?: string };
    const defaultBranch = repoInfo.default_branch || 'master';

    const refRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/git/ref/heads/${encodeURIComponent(defaultBranch)}`,
      { headers: githubHeaders(token) }
    );
    if (!refRes.ok) return false;
    const refInfo = (await refRes.json()) as { object?: { sha?: string } };
    const baseSha = refInfo.object?.sha;
    if (!baseSha) return false;

    const createRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/git/refs`, {
      method: 'POST',
      headers: { ...githubHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref: `refs/heads/${GITHUB_DATA_BRANCH}`,
        sha: baseSha,
      }),
    });
    return createRes.ok || createRes.status === 422;
  } catch (err) {
    console.warn('Failed to ensure remote data branch on GitHub:', err);
    return false;
  }
}

async function pushRemoteStore(store: StoreSchema): Promise<void> {
  const token = getGithubToken();
  if (!token || !GITHUB_REPO) return;

  try {
    const branchReady = await ensureRemoteBranch(token);
    if (!branchReady) return;

    const fileUrl = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_STORE_FILE}`;
    let existingSha: string | undefined;

    const getRes = await fetch(
      `${fileUrl}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`,
      { headers: githubHeaders(token) }
    );
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string };
      existingSha = existing.sha;
    }

    const contentBase64 = Buffer.from(JSON.stringify(store, null, 2), 'utf-8').toString('base64');
    const putRes = await fetch(fileUrl, {
      method: 'PUT',
      headers: { ...githubHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Sync RopaBrief store (${store.reports.length} reports)`,
        content: contentBase64,
        branch: GITHUB_DATA_BRANCH,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errText = await putRes.text();
      console.warn(`GitHub remote store sync returned ${putRes.status}: ${errText.slice(0, 200)}`);
    }
  } catch (err) {
    console.warn('Failed to push remote store to GitHub:', err);
  }
}

async function pushRemoteChartBlob(filename: string, buffer: Buffer): Promise<boolean> {
  const token = getGithubToken();
  if (!token || !GITHUB_REPO) return false;

  const safeName = path.basename(filename);
  try {
    const branchReady = await ensureRemoteBranch(token);
    if (!branchReady) return false;

    const fileUrl = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_CHARTS_DIR}/${encodeURIComponent(safeName)}`;
    let existingSha: string | undefined;

    const getRes = await fetch(
      `${fileUrl}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`,
      { headers: githubHeaders(token) }
    );
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string };
      existingSha = existing.sha;
    }

    const putRes = await fetch(fileUrl, {
      method: 'PUT',
      headers: { ...githubHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Sync chart asset ${safeName}`,
        content: buffer.toString('base64'),
        branch: GITHUB_DATA_BRANCH,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errText = await putRes.text();
      console.warn(`GitHub chart sync for ${safeName} returned ${putRes.status}: ${errText.slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`Failed to push chart ${safeName} to GitHub:`, err);
    return false;
  }
}

async function fetchRemoteChartBlob(filename: string): Promise<Buffer | null> {
  const token = getGithubToken();
  if (!token || !GITHUB_REPO) return null;

  const safeName = path.basename(filename);
  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_CHARTS_DIR}/${encodeURIComponent(safeName)}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`;
    const res = await fetch(url, { headers: githubHeaders(token) });
    if (!res.ok) return null;

    const data = (await res.json()) as { content?: string; download_url?: string };
    if (data.content) {
      return Buffer.from(data.content.replace(/\s+/g, ''), 'base64');
    }
    if (data.download_url) {
      const rawRes = await fetch(data.download_url, { headers: githubHeaders(token) });
      if (rawRes.ok) {
        return Buffer.from(await rawRes.arrayBuffer());
      }
    }
  } catch (err) {
    console.warn(`Failed to fetch chart ${safeName} from GitHub:`, err);
  }
  return null;
}

export async function persistChartBuffer(filename: string, buffer: Buffer): Promise<string> {
  const safeName = path.basename(filename);
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  const targetPath = path.join(UPLOADS_DIR, safeName);
  const tempPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tempPath, buffer);
  await fs.rename(tempPath, targetPath);

  const op = async () => {
    await pushRemoteChartBlob(safeName, buffer);
  };
  writeQueue = writeQueue.then(op, op);
  await writeQueue;
  return `/api/uploads/${safeName}`;
}

export async function ensureLocalChartFile(filename: string): Promise<string | null> {
  const safeName = path.basename(filename);
  if (!safeName || safeName === '.' || safeName === '..') return null;

  const fullPath = path.join(UPLOADS_DIR, safeName);
  try {
    await fs.access(fullPath);
    return fullPath;
  } catch {
    // Cache miss on ephemeral disk — fetch once from report-data branch
  }

  const inflight = inflightChartFetches.get(safeName);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    const buf = await fetchRemoteChartBlob(safeName);
    if (!buf || buf.length === 0) return null;
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    const tempPath = `${fullPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.writeFile(tempPath, buf);
    await fs.rename(tempPath, fullPath);
    return fullPath;
  })().finally(() => {
    inflightChartFetches.delete(safeName);
  });

  inflightChartFetches.set(safeName, task);
  return task;
}

async function writeLocalStoreFile(store: StoreSchema): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(store, null, 2), 'utf-8');
  await fs.rename(tempPath, STORE_PATH);
}

async function loadOrCreateStore(): Promise<StoreSchema> {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });

  const remoteStore = await fetchRemoteStore();
  if (remoteStore) {
    await writeLocalStoreFile(remoteStore);
    return remoteStore;
  }

  try {
    const raw = await fs.readFile(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StoreSchema;
    if (parsed && Array.isArray(parsed.reports) && typeof parsed.webhookToken === 'string') {
      return parsed;
    }
  } catch {
    // Store doesn't exist yet; initialize empty below
  }

  const initial: StoreSchema = {
    webhookToken: `rb_${crypto.randomBytes(20).toString('hex')}`,
    reports: [],
  };
  await writeLocalStoreFile(initial);
  return initial;
}

async function ensureStore(): Promise<StoreSchema> {
  if (!initPromise) {
    initPromise = loadOrCreateStore().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  const raw = await fs.readFile(STORE_PATH, 'utf-8');
  return JSON.parse(raw) as StoreSchema;
}

async function writeStore(store: StoreSchema): Promise<void> {
  const op = async () => {
    await writeLocalStoreFile(store);
    await pushRemoteStore(store);
  };
  writeQueue = writeQueue.then(op, op);
  await writeQueue;
}

export async function getActiveWebhookToken(): Promise<{ token: string; isEnvManaged: boolean }> {
  const envSecret = process.env.WEBHOOK_SECRET?.trim();
  if (envSecret) {
    return { token: envSecret, isEnvManaged: true };
  }
  const store = await ensureStore();
  return { token: store.webhookToken, isEnvManaged: false };
}

function sortReports(reports: DailyReport[]): DailyReport[] {
  return [...reports].sort((a, b) => {
    const dateDiff = b.reportDate.localeCompare(a.reportDate);
    if (dateDiff !== 0) return dateDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function parseHorizonsFromLegacy(report: DailyReport): QuantHorizonForecast[] | undefined {
  const existing = report.forecast.horizons;
  if (existing && existing.length > 0) return existing;

  const summary = report.forecast.summary || '';
  if (!summary) return undefined;

  let primaryP10: number | undefined;
  let primaryP90: number | undefined;
  const rangeMatch = (report.forecast.targetRange || '').match(/\$([\d.]+)\s*[–-]\s*\$([\d.]+)/);
  if (rangeMatch) {
    const p10Val = Number(rangeMatch[1]);
    const p90Val = Number(rangeMatch[2]);
    if (Number.isFinite(p10Val) && Number.isFinite(p90Val)) {
      primaryP10 = p10Val;
      primaryP90 = p90Val;
    }
  }

  const parsed: QuantHorizonForecast[] = [];
  const parts = summary.split('·');
  for (let idx = 0; idx < parts.length; idx += 1) {
    const m = parts[idx]
      .trim()
      .match(/^(5\s*dni|2\s*tyg\.|\d+\s*dni)\s*:\s*(\d+)%\s*szans\s*na\s*(wzrost|spadek).*?cel\s*\$([\d.]+)/i);
    if (!m) continue;
    const rawLabel = m[1].replace(/\s+/g, ' ').trim();
    const isTwoWeeks = rawLabel.toLowerCase().includes('tyg');
    const horizonDays = isTwoWeeks ? 10 : Number.parseInt(rawLabel, 10) || 5;
    const horizonLabel = isTwoWeeks ? '2 tyg.' : `${horizonDays} dni`;
    const pct = Number(m[2]) / 100;
    const isUp = m[3].toLowerCase() === 'wzrost';
    const pUp = Number((isUp ? pct : 1 - pct).toFixed(4));
    const p50 = Number(m[4]);
    if (!Number.isFinite(p50)) continue;

    const direction: ForecastDirection = pUp >= 0.55 ? 'up' : pUp <= 0.45 ? 'down' : 'neutral';
    const usePrimaryRange = idx === 0 && primaryP10 !== undefined && primaryP90 !== undefined;
    parsed.push({
      horizonDays,
      horizonLabel,
      pUp,
      direction,
      p10: usePrimaryRange ? primaryP10! : p50,
      p50,
      p90: usePrimaryRange ? primaryP90! : p50,
    });
  }

  return parsed.length > 0 ? parsed : undefined;
}

export function enrichStoredReports(reports: DailyReport[]): DailyReport[] {
  const chronological = [...reports].sort((a, b) => {
    const dateDiff = a.reportDate.localeCompare(b.reportDate);
    if (dateDiff !== 0) return dateDiff;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const upgraded = chronological.map((report, idx) => {
    let brent = report.brent;
    if (brent.changeUsd === 0 && brent.changePct === 0) {
      const prevSameOrEarlier = chronological
        .slice(0, idx)
        .reverse()
        .find((prev) => prev.reportDate < report.reportDate && prev.brent.price > 0);
      if (prevSameOrEarlier) {
        const changeUsd = Number((brent.price - prevSameOrEarlier.brent.price).toFixed(2));
        const changePct = Number(((changeUsd / prevSameOrEarlier.brent.price) * 100).toFixed(2));
        brent = { ...brent, changeUsd, changePct };
      }
    }

    const explanationByTitle = new Map<string, string>();
    const commentaryLines = (report.aiCommentary || '')
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    let duplicateDriverLines = 0;

    for (const line of commentaryLines) {
      const bulletMatch = line.match(/^[•\-*]\s*(.+?)\s*—\s*(.+)$/);
      if (bulletMatch) {
        const titleKey = bulletMatch[1].replace(/^\[[^\]]+\]\s*/g, '').trim().toLowerCase();
        const expl = bulletMatch[2].trim();
        if (titleKey && expl) {
          explanationByTitle.set(titleKey, expl);
        }
      }
    }

    const upgradedDrivers: NewsDriver[] = (report.forecast.newsDrivers || []).map((driver) => {
      const key = driver.title.trim().toLowerCase();
      const matchedExpl = explanationByTitle.get(key);
      if (matchedExpl) duplicateDriverLines += 1;
      if (!driver.summary && matchedExpl) {
        return { ...driver, summary: matchedExpl };
      }
      return driver;
    });

    const horizons = parseHorizonsFromLegacy(report);

    let aiCommentary = report.aiCommentary;
    const isPureDriverDuplicate =
      commentaryLines.length > 0 &&
      duplicateDriverLines > 0 &&
      commentaryLines.every((l) => /^[•\-*]\s*.+?\s*—\s*.+$/.test(l));

    if (isPureDriverDuplicate) {
      const brentChgStr =
        brent.changePct !== 0
          ? ` (${brent.changePct > 0 ? '+' : ''}${brent.changePct.toFixed(2)}%)`
          : '';
      const wtiChgStr =
        report.wti.changePct !== 0
          ? ` (${report.wti.changePct > 0 ? '+' : ''}${report.wti.changePct.toFixed(2)}%)`
          : '';
      const spreadVal = Number((brent.price - report.wti.price).toFixed(2));
      const parts: string[] = [
        `• Przebieg sesji: Brent zamknął notowania po $${brent.price.toFixed(2)}${brentChgStr}, a WTI po $${report.wti.price.toFixed(2)}${wtiChgStr}. Spread Brent–WTI wyniósł $${spreadVal.toFixed(2)}.`,
      ];
      if (report.forecast.summary) {
        parts.push(
          `• Prognoza modelu Oil Quant: ${report.forecast.summary}${report.forecast.targetRange ? ` (${report.forecast.targetRange})` : ''}.`
        );
      }
      if (upgradedDrivers.length > 0) {
        const bullCount = upgradedDrivers.filter((d) => d.impact === 'bullish').length;
        const bearCount = upgradedDrivers.filter((d) => d.impact === 'bearish').length;
        parts.push(
          `• Bilans wiadomości: Wyodrębniono ${upgradedDrivers.length} kluczowe impulsy (${bullCount} pro-wzrostowe, ${bearCount} pro-spadkowe), w tym: ${upgradedDrivers[0].title}.`
        );
      }
      aiCommentary = parts.join('\n');
    }

    return {
      ...report,
      brent,
      aiCommentary,
      forecast: {
        ...report.forecast,
        newsDrivers: upgradedDrivers,
        ...(horizons ? { horizons } : {}),
      },
    };
  });

  return sortReports(upgraded);
}

export async function listReports(): Promise<DailyReport[]> {
  const store = await ensureStore();
  return enrichStoredReports(store.reports);
}

export async function listReportsWithMeta(): Promise<{
  reports: DailyReport[];
  backtest?: BacktestSummary;
}> {
  const store = await ensureStore();
  const reports = enrichStoredReports(store.reports);
  const backtest =
    store.latestBacktest ?? reports.find((r) => r.backtest && r.backtest.horizons.length > 0)?.backtest;
  return { reports, ...(backtest ? { backtest } : {}) };
}

export async function upsertReport(report: DailyReport): Promise<DailyReport> {
  const store = await ensureStore();
  // Replace an existing report for the same date and source so daily re-runs update cleanly
  store.reports = store.reports.filter(
    (item) =>
      !(item.reportDate === report.reportDate && (item.source === 'demo' || item.source === report.source))
  );
  const existingIdx = store.reports.findIndex((item) => item.id === report.id);
  if (existingIdx >= 0) {
    store.reports[existingIdx] = report;
  } else {
    store.reports.unshift(report);
  }

  if (report.backtest && report.backtest.horizons.length > 0) {
    store.latestBacktest = report.backtest;
  }

  // Keep up to 30 reports total and decouple any legacy inline base64 PNGs to separate chart blobs
  const trimmed = sortReports(store.reports).slice(0, 30);
  const migrated: DailyReport[] = [];
  for (const item of trimmed) {
    if (item.chart?.imageUrl?.startsWith('data:image/')) {
      const migratedUrl = await saveBase64ChartImage(item.chart.imageUrl, item.reportDate);
      migrated.push({
        ...item,
        chart: {
          ...item.chart,
          imageUrl: migratedUrl ?? undefined,
        },
      });
    } else {
      migrated.push(item);
    }
  }
  store.reports = migrated;
  await writeStore(store);
  return report;
}

function extFromMimeType(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('svg')) return '.svg';
  return '.png';
}

export async function saveBase64ChartImage(
  input: string,
  reportDateHint?: string
): Promise<string | undefined> {
  if (!input || typeof input !== 'string') return undefined;
  let mimeType = 'image/png';
  let rawBase64 = input.trim();

  const dataUrlMatch = rawBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1];
    rawBase64 = dataUrlMatch[2];
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0) return undefined;

  const digest = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 10);
  const safeDate =
    reportDateHint && /^\d{4}-\d{2}-\d{2}$/.test(reportDateHint)
      ? reportDateHint
      : new Date().toISOString().slice(0, 10);
  const filename = `chart-${safeDate}-${digest}${extFromMimeType(mimeType)}`;
  return persistChartBuffer(filename, buffer);
}

export async function saveGeneratedSvgChart(
  reportDate: string,
  series: ChartPoint[],
  brentPrice: number,
  wtiPrice: number
): Promise<string> {
  const svg = buildBotStyleChartSvg(reportDate, series, brentPrice, wtiPrice);
  const buffer = Buffer.from(svg, 'utf-8');
  const digest = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 8);
  const filename = `chart-${reportDate}-${digest}.svg`;
  return persistChartBuffer(filename, buffer);
}

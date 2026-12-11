// GitHub report-data persistence and local chart upload cache
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BacktestSummary,
  DailyReport,
  ForecastDirection,
  NewsDriver,
  QuantHorizonForecast,
} from '../src/types.ts';

interface StoreSchema {
  reports: DailyReport[];
  latestBacktest?: BacktestSummary;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const SAFE_CHART_FILENAME_RE =
  /^(?:chart-\d{4}-\d{2}-\d{2}-[a-f0-9]{8,16}|bot-\d{10,16}-[a-f0-9]{8,16})\.(?:png|jpe?g|webp)$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_CHART_BYTES = 10 * 1024 * 1024;
const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_NEGATIVE_CACHE_ENTRIES = 500;
const MAX_INFLIGHT_CHART_FETCHES = 32;

export function getUploadsDir(): string {
  return UPLOADS_DIR;
}

export function isSafeChartFilename(filename: string): boolean {
  if (!filename || typeof filename !== 'string') return false;
  if (path.basename(filename) !== filename) return false;
  return SAFE_CHART_FILENAME_RE.test(filename);
}

export function detectRasterImageExt(buffer: Buffer): '.png' | '.jpg' | '.webp' | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return '.png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

export function sanitizeSafeChartUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/api/uploads/')) {
    const filename = trimmed.slice('/api/uploads/'.length);
    return isSafeChartFilename(filename) ? `/api/uploads/${filename}` : undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject malformed URLs
  }
  return undefined;
}

let initPromise: Promise<StoreSchema> | null = null;
let cachedStore: StoreSchema | null = null;
let storeMutex: Promise<void> = Promise.resolve();
let chartWriteQueue: Promise<void> = Promise.resolve();

const RAW_GITHUB_REPO = (process.env.GITHUB_REPO || 'Szczuras/ropabrief').trim();
const GITHUB_REPO = GITHUB_REPO_RE.test(RAW_GITHUB_REPO) ? RAW_GITHUB_REPO : '';
if (RAW_GITHUB_REPO && !GITHUB_REPO) {
  console.warn('Ignoring invalid GITHUB_REPO format.');
}
const GITHUB_DATA_BRANCH = (process.env.GITHUB_DATA_BRANCH || 'report-data').trim();
const GITHUB_STORE_FILE = 'store.json';
const GITHUB_CHARTS_DIR = 'charts';
const inflightChartFetches = new Map<string, Promise<string | null>>();
const missingChartCache = new Map<string, number>();

function getGithubToken(): string {
  return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
}

function githubHeaders(token: string, accept = 'application/vnd.github+json'): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    'User-Agent': 'RopaBrief-Store',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function normalizeTradingDate(isoDate: string): string {
  const parts = String(isoDate || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [year, month, day] = parts;
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay();
  if (dow === 0) {
    // NYMEX Sunday evening futures open belongs to Monday's trading session
    d.setUTCDate(d.getUTCDate() + 1);
  } else if (dow === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
  } else {
    return isoDate;
  }
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function normalizeStoreObject(raw: unknown): StoreSchema | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.reports)) return null;

  const byDate = new Map<string, DailyReport>();
  for (const item of obj.reports as DailyReport[]) {
    if (!item || typeof item !== 'object') continue;
    const normDate = normalizeTradingDate(item.reportDate);
    const normalized: DailyReport =
      normDate !== item.reportDate ? { ...item, reportDate: normDate } : item;
    const existing = byDate.get(normDate);
    if (!existing || String(normalized.createdAt || '') > String(existing.createdAt || '')) {
      byDate.set(normDate, normalized);
    }
  }
  const normalizedReports = Array.from(byDate.values()).sort((a, b) =>
    b.reportDate.localeCompare(a.reportDate)
  );

  const store: StoreSchema = {
    reports: normalizedReports,
  };
  if (obj.latestBacktest && typeof obj.latestBacktest === 'object') {
    store.latestBacktest = obj.latestBacktest as BacktestSummary;
  }
  // Explicitly strip any legacy plaintext webhookToken field
  return store;
}

function recordMissingChart(filename: string): void {
  const now = Date.now();
  if (missingChartCache.size >= MAX_NEGATIVE_CACHE_ENTRIES) {
    for (const [key, expiresAt] of missingChartCache) {
      if (expiresAt <= now) missingChartCache.delete(key);
    }
    if (missingChartCache.size >= MAX_NEGATIVE_CACHE_ENTRIES) {
      const oldestKey = missingChartCache.keys().next().value;
      if (oldestKey) missingChartCache.delete(oldestKey);
    }
  }
  missingChartCache.set(filename, now + NEGATIVE_CACHE_TTL_MS);
}

function isNegativelyCached(filename: string): boolean {
  const expiresAt = missingChartCache.get(filename);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    missingChartCache.delete(filename);
    return false;
  }
  return true;
}

async function fetchRemoteStore(): Promise<StoreSchema | null> {
  const token = getGithubToken();
  if (!token || !GITHUB_REPO) return null;

  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_STORE_FILE}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`;
    // Use raw media type so files > 1 MB are returned directly without base64 truncation
    const res = await fetch(url, {
      headers: githubHeaders(token, 'application/vnd.github.raw+json'),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const text = await res.text();
    const parsed = JSON.parse(text) as unknown;
    return normalizeStoreObject(parsed);
  } catch (err) {
    console.warn('Failed to fetch remote store from GitHub:', err);
  }
  return null;
}

async function ensureRemoteBranch(token: string): Promise<boolean> {
  try {
    const branchRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/git/ref/heads/${encodeURIComponent(GITHUB_DATA_BRANCH)}`,
      {
        headers: githubHeaders(token),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      }
    );
    if (branchRes.ok) return true;

    const repoRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}`, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!repoRes.ok) return false;
    const repoInfo = (await repoRes.json()) as { default_branch?: string };
    const defaultBranch = repoInfo.default_branch || 'master';

    const refRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/git/ref/heads/${encodeURIComponent(defaultBranch)}`,
      {
        headers: githubHeaders(token),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      }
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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
    const cleanStore: StoreSchema = {
      reports: store.reports,
      ...(store.latestBacktest ? { latestBacktest: store.latestBacktest } : {}),
    };
    const contentBase64 = Buffer.from(JSON.stringify(cleanStore, null, 2), 'utf-8').toString('base64');

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let existingSha: string | undefined;
      const getRes = await fetch(
        `${fileUrl}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`,
        {
          headers: githubHeaders(token),
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        }
      );
      if (getRes.ok) {
        const existing = (await getRes.json()) as { sha?: string };
        existingSha = existing.sha;
      }

      const putRes = await fetch(fileUrl, {
        method: 'PUT',
        headers: { ...githubHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `Sync RopaBrief store (${cleanStore.reports.length} reports)`,
          content: contentBase64,
          branch: GITHUB_DATA_BRANCH,
          ...(existingSha ? { sha: existingSha } : {}),
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (putRes.ok) return;
      if (putRes.status === 409 && attempt === 0) continue;

      const errText = await putRes.text();
      console.warn(`GitHub remote store sync returned ${putRes.status}: ${errText.slice(0, 200)}`);
      return;
    }
  } catch (err) {
    console.warn('Failed to push remote store to GitHub:', err);
  }
}

async function pushRemoteChartBlob(filename: string, buffer: Buffer): Promise<boolean> {
  const token = getGithubToken();
  if (!token || !GITHUB_REPO) return false;

  const safeName = path.basename(filename);
  if (!isSafeChartFilename(safeName)) return false;

  try {
    const branchReady = await ensureRemoteBranch(token);
    if (!branchReady) return false;

    const fileUrl = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_CHARTS_DIR}/${encodeURIComponent(safeName)}`;
    let existingSha: string | undefined;

    const getRes = await fetch(
      `${fileUrl}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`,
      {
        headers: githubHeaders(token),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      }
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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
  if (!isSafeChartFilename(safeName)) return null;

  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_CHARTS_DIR}/${encodeURIComponent(safeName)}?ref=${encodeURIComponent(GITHUB_DATA_BRANCH)}`;
    // Request raw bytes directly from api.github.com (works >1 MB and avoids forwarding auth to external download_url)
    const res = await fetch(url, {
      headers: githubHeaders(token, 'application/vnd.github.raw+json'),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_CHART_BYTES) return null;
    if (!detectRasterImageExt(buf)) return null;
    return buf;
  } catch (err) {
    console.warn(`Failed to fetch chart ${safeName} from GitHub:`, err);
  }
  return null;
}

export async function persistChartBuffer(filename: string, buffer: Buffer): Promise<string> {
  const safeName = path.basename(filename);
  if (!isSafeChartFilename(safeName)) {
    throw new Error('Nieprawidłowa nazwa pliku wykresu.');
  }
  if (buffer.length === 0 || buffer.length > MAX_CHART_BYTES || !detectRasterImageExt(buffer)) {
    throw new Error('Plik wykresu musi być poprawnym obrazem PNG, JPEG lub WEBP.');
  }

  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  const targetPath = path.join(UPLOADS_DIR, safeName);
  const tempPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tempPath, buffer);
  await fs.rename(tempPath, targetPath);
  missingChartCache.delete(safeName);

  const op = async () => {
    await pushRemoteChartBlob(safeName, buffer);
  };
  chartWriteQueue = chartWriteQueue.then(op, op);
  await chartWriteQueue;
  return `/api/uploads/${safeName}`;
}

export async function ensureLocalChartFile(filename: string): Promise<string | null> {
  if (!isSafeChartFilename(filename)) return null;

  const fullPath = path.join(UPLOADS_DIR, filename);
  try {
    await fs.access(fullPath);
    return fullPath;
  } catch {
    // Cache miss on ephemeral disk — check negative cache before hitting GitHub
  }

  if (isNegativelyCached(filename)) {
    return null;
  }

  const inflight = inflightChartFetches.get(filename);
  if (inflight) return inflight;

  if (inflightChartFetches.size >= MAX_INFLIGHT_CHART_FETCHES) {
    return null;
  }

  const task = (async (): Promise<string | null> => {
    const buf = await fetchRemoteChartBlob(filename);
    if (!buf || buf.length === 0) {
      recordMissingChart(filename);
      return null;
    }
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    const tempPath = `${fullPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.writeFile(tempPath, buf);
    await fs.rename(tempPath, fullPath);
    return fullPath;
  })().finally(() => {
    inflightChartFetches.delete(filename);
  });

  inflightChartFetches.set(filename, task);
  return task;
}

async function writeLocalStoreFile(store: StoreSchema): Promise<void> {
  const cleanStore: StoreSchema = {
    reports: store.reports,
    ...(store.latestBacktest ? { latestBacktest: store.latestBacktest } : {}),
  };
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(cleanStore, null, 2), 'utf-8');
  await fs.rename(tempPath, STORE_PATH);
  cachedStore = cleanStore;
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
    const parsed = normalizeStoreObject(JSON.parse(raw));
    if (parsed) {
      cachedStore = parsed;
      return parsed;
    }
  } catch {
    // Store doesn't exist yet; initialize empty below
  }

  const initial: StoreSchema = { reports: [] };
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
  if (cachedStore) return cachedStore;

  const raw = await fs.readFile(STORE_PATH, 'utf-8');
  const parsed = normalizeStoreObject(JSON.parse(raw)) ?? { reports: [] };
  cachedStore = parsed;
  return parsed;
}

export async function getActiveWebhookToken(): Promise<{ token: string | null; isEnvManaged: boolean }> {
  const envSecret = process.env.WEBHOOK_SECRET?.trim() || '';
  if (envSecret) {
    return { token: envSecret, isEnvManaged: true };
  }
  return { token: null, isEnvManaged: false };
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
  let result: DailyReport = report;
  const op = async () => {
    const current = await ensureStore();
    const nextReports = current.reports.filter(
      (item) =>
        !(item.reportDate === report.reportDate && (item.source === 'demo' || item.source === report.source))
    );
    const existingIdx = nextReports.findIndex((item) => item.id === report.id);
    if (existingIdx >= 0) {
      nextReports[existingIdx] = report;
    } else {
      nextReports.unshift(report);
    }

    const nextBacktest =
      report.backtest && report.backtest.horizons.length > 0
        ? report.backtest
        : current.latestBacktest;

    // Keep up to 30 reports total and decouple any legacy inline base64 raster images
    const trimmed = sortReports(nextReports).slice(0, 30);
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

    const nextStore: StoreSchema = {
      reports: migrated,
      ...(nextBacktest ? { latestBacktest: nextBacktest } : {}),
    };
    await writeLocalStoreFile(nextStore);
    await pushRemoteStore(nextStore);
    result = report;
  };

  const nextTask = storeMutex.then(op, op);
  storeMutex = nextTask.then(
    () => undefined,
    () => undefined
  );
  await nextTask;
  return result;
}

export async function saveBase64ChartImage(
  input: string,
  reportDateHint?: string
): Promise<string | undefined> {
  if (!input || typeof input !== 'string') return undefined;
  let rawBase64 = input.trim();

  const dataUrlMatch = rawBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    const declaredMime = dataUrlMatch[1].toLowerCase();
    // Explicitly reject SVG data URIs
    if (declaredMime.includes('svg')) return undefined;
    rawBase64 = dataUrlMatch[2];
  }

  // Bound base64 length before decoding (~14 MB base64 for 10 MB binary)
  if (rawBase64.length > Math.ceil((MAX_CHART_BYTES * 4) / 3) + 128) {
    return undefined;
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_CHART_BYTES) return undefined;

  const verifiedExt = detectRasterImageExt(buffer);
  if (!verifiedExt) return undefined;

  const digest = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 10);
  const safeDate =
    reportDateHint && /^\d{4}-\d{2}-\d{2}$/.test(reportDateHint)
      ? reportDateHint
      : new Date().toISOString().slice(0, 10);
  const filename = `chart-${safeDate}-${digest}${verifiedExt}`;
  return persistChartBuffer(filename, buffer);
}

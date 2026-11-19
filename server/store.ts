import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChartPoint, DailyReport } from '../src/types.ts';

interface StoreSchema {
  webhookToken: string;
  reports: DailyReport[];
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

function formatOffsetDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

async function createSampleReports(): Promise<DailyReport[]> {
  const specs: Array<{
    daysAgo: number;
    headline: string;
    brent: { price: number; changeUsd: number; changePct: number; high: number; low: number };
    wti: { price: number; changeUsd: number; changePct: number; high: number; low: number };
    direction: 'up' | 'down' | 'neutral';
    confidence: string;
    targetRange: string;
    summary: string;
    newsDrivers: DailyReport['forecast']['newsDrivers'];
    aiCommentary: string;
    series: ChartPoint[];
  }> = [
    {
      daysAgo: 0,
      headline: 'Ropa odbija po spadku zapasów w USA i utrzymaniu dyscypliny wydobycia OPEC+',
      brent: { price: 74.82, changeUsd: 1.18, changePct: 1.6, high: 75.15, low: 73.45 },
      wti: { price: 70.94, changeUsd: 1.04, changePct: 1.49, high: 71.3, low: 69.72 },
      direction: 'up',
      confidence: 'Umiarkowanie wysoka (68%)',
      targetRange: 'Brent 75.40 – 76.60 USD',
      summary:
        'Przewaga czynników popytowych w krótkim horyzoncie 24–48h. Wyraźniejszy od prognoz spadek zapasów ropy i destylatów w raporcie EIA wspiera scenariusz testu strefy 75,50–76,00 USD na Brent.',
      newsDrivers: [
        {
          title: 'EIA raportuje spadek amerykańskich zapasów ropy o 3,1 mln baryłek wobec prognozy -0,9 mln',
          impact: 'bullish',
          source: 'EIA / Reuters',
        },
        {
          title: 'Kluczowi producenci OPEC+ potwierdzają brak przyspieszenia zwiększania limitów w kwartale',
          impact: 'bullish',
          source: 'Bloomberg Energy',
        },
        {
          title: 'Marże rafineryjne w Europie pozostają stabilne przed szczytem sezonu logistycznego',
          impact: 'neutral',
          source: 'Argus Media',
        },
      ],
      aiCommentary:
        'Rynek ropy otworzył sesję spokojnie, ale popołudniowy odczyt zapasów w USA wyraźnie przechylił szalę na stronę kupujących. Brent wybił lokalny opór przy 74,40 USD, a spread Brent–WTI utrzymał się w zdrowym przedziale blisko 3,88 USD.\n\n• Kluczowy impuls: Głębszy od oczekiwań ubytek zapasów destylatów oraz utrzymane wysokie wykorzystanie mocy przerobowych rafinerii w USA.\n• Ryzyko dla scenariusza wzrostowego: Umocnienie dolara po popołudniowych danych makro może ograniczyć skalę ruchu powyżej 76 USD.\n• Wniosek na kolejne 24h: Utrzymanie Brent powyżej 74,20 USD sprzyja kontynuacji łagodnego podejścia w górę bez gwałtownego skoku zmienności.',
      series: [
        { label: '08:00', brent: 73.65, wti: 69.88 },
        { label: '10:00', brent: 73.84, wti: 70.05 },
        { label: '12:00', brent: 73.72, wti: 69.96 },
        { label: '14:00', brent: 74.18, wti: 70.35 },
        { label: '16:00', brent: 74.68, wti: 70.82 },
        { label: '18:00', brent: 74.95, wti: 71.08 },
        { label: '20:00', brent: 74.82, wti: 70.94 },
      ],
    },
    {
      daysAgo: 1,
      headline: 'Konsolidacja pod oporem 74 USD w oczekiwaniu na tygodniowe dane o zapasach',
      brent: { price: 73.64, changeUsd: 0.28, changePct: 0.38, high: 74.05, low: 73.1 },
      wti: { price: 69.9, changeUsd: 0.21, changePct: 0.3, high: 70.35, low: 69.4 },
      direction: 'up',
      confidence: 'Średnia (58%)',
      targetRange: 'Brent 74.00 – 75.10 USD',
      summary:
        'Rynek wycenia ostrożne odbicie po wcześniejszej wyprzedaży. Słabszy dolar i stabilizacja importu rafineryjnego w Azji tworzą bazę pod wzrost, jeśli jutrzejsze dane o zapasach potwierdzą mniejszą podaż.',
      newsDrivers: [
        {
          title: 'Wstępne szacunki API wskazują na spadek zapasów ropy w hubie Cushing',
          impact: 'bullish',
          source: 'API Weekly',
        },
        {
          title: 'Indeks PMI dla przemysłu w strefie euro bez zaskoczeń — brak presji na rewizję popytu',
          impact: 'neutral',
          source: 'S&P Global',
        },
      ],
      aiCommentary:
        'Sesja przebiegła pod znakiem niskiej zmienności i obrony strefy 73,10 USD na Brent. Inwestorzy wyraźnie wstrzymywali się z większymi pozycjami przed publikacją oficjalnych danych o zapasach w USA.\n\n• Struktura krzywej terminowej nadal wykazuje lekkie backwardation, co potwierdza brak nadpodaży fizycznej na najbliższych dostawach.\n• Wstępny raport API sprzyja lekkiemu optymizmowi na otwarciu kolejnej sesji.',
      series: [
        { label: '08:00', brent: 73.32, wti: 69.62 },
        { label: '10:00', brent: 73.2, wti: 69.48 },
        { label: '12:00', brent: 73.45, wti: 69.72 },
        { label: '14:00', brent: 73.88, wti: 70.12 },
        { label: '16:00', brent: 73.71, wti: 69.95 },
        { label: '18:00', brent: 73.58, wti: 69.85 },
        { label: '20:00', brent: 73.64, wti: 69.9 },
      ],
    },
    {
      daysAgo: 2,
      headline: 'Korekta na ropie po wyższych szacunkach eksportu z basenu Atlantyku',
      brent: { price: 73.36, changeUsd: -0.94, changePct: -1.27, high: 74.42, low: 73.05 },
      wti: { price: 69.69, changeUsd: -0.88, changePct: -1.25, high: 70.68, low: 69.34 },
      direction: 'neutral',
      confidence: 'Średnia (54%)',
      targetRange: 'Brent 72.90 – 74.10 USD',
      summary:
        'Po dynamicznej korekcie prawdopodobne wyhamowanie spadków i stabilizacja w wąskim przedziale. Premia geopolityczna wyparowała, ale strefa 73 USD przyciąga popyt rafineryjny.',
      newsDrivers: [
        {
          title: 'Wzrost załadunków eksportowych z USA i Gujany zwiększa dostępność lekkiej ropy w Europie',
          impact: 'bearish',
          source: 'Kpler',
        },
        {
          title: 'Rafinerie w Indiach zwiększają zakupy spotowe przy cenie poniżej 74 USD/bbl',
          impact: 'bullish',
          source: 'Platts',
        },
      ],
      aiCommentary:
        'Poniedziałkowe informacje o większej dostępności ładunków z basenu Atlantyku wywołały realizację zysków z końca ubiegłego tygodnia. Zarówno Brent, jak i WTI oddały ponad 1,2%, testując psychologiczne wsparcia (73 USD oraz 69,50 USD).\n\n• Brak eskalacji zakłóceń transportowych sprawił, że fundusze zredukowały część długich pozycji.\n• Przy obecnych poziomach uaktywnia się fizyczny popyt z Azji, co powinno ograniczać dalszy potencjał spadkowy w krótkim terminie.',
      series: [
        { label: '08:00', brent: 74.3, wti: 70.57 },
        { label: '10:00', brent: 74.15, wti: 70.44 },
        { label: '12:00', brent: 73.85, wti: 70.12 },
        { label: '14:00', brent: 73.5, wti: 69.81 },
        { label: '16:00', brent: 73.18, wti: 69.49 },
        { label: '18:00', brent: 73.44, wti: 69.74 },
        { label: '20:00', brent: 73.36, wti: 69.69 },
      ],
    },
    {
      daysAgo: 3,
      headline: 'Presja na notowania po słabszym odczycie przerobu ropy w Chinach',
      brent: { price: 74.3, changeUsd: -0.62, changePct: -0.83, high: 75.1, low: 74.12 },
      wti: { price: 70.57, changeUsd: -0.55, changePct: -0.77, high: 71.25, low: 70.32 },
      direction: 'down',
      confidence: 'Umiarkowanie wysoka (64%)',
      targetRange: 'Brent 73.10 – 74.20 USD',
      summary:
        'Słabsze dane z azjatyckiego sektora rafineryjnego przy jednoczesnym wzroście podaży spoza OPEC wskazują na przewagę podaży w perspektywie kolejnej sesji.',
      newsDrivers: [
        {
          title: 'Przerób ropy w niezależnych rafineriach w prowincji Shandong spadł o 2,4% m/m',
          impact: 'bearish',
          source: 'Reuters Energy',
        },
        {
          title: 'Prognoza IEA wskazuje na komfortowy bilans rynku w nadchodzącym kwartale',
          impact: 'bearish',
          source: 'IEA Oil Market Report',
        },
      ],
      aiCommentary:
        'Doniesienia z Azji osłabiły nastroje na rynku surowców energetycznych. Mimo porannej próby utrzymania poziomu 75 USD na Brent, druga część dnia przyniosła systematyczne osuwanie się kursu.\n\n• Rynek szczególnie wrażliwie reaguje na tempo odbudowy popytu na olej napędowy i paliwo lotnicze w Chinach.\n• Dopóki nie pojawią się twarde sygnały poprawy marż w Azji, podejścia w okolice 75 USD będą wykorzystywane do sprzedaży.',
      series: [
        { label: '08:00', brent: 74.95, wti: 71.12 },
        { label: '10:00', brent: 74.82, wti: 71.0 },
        { label: '12:00', brent: 74.66, wti: 70.89 },
        { label: '14:00', brent: 74.51, wti: 70.75 },
        { label: '16:00', brent: 74.24, wti: 70.48 },
        { label: '18:00', brent: 74.38, wti: 70.64 },
        { label: '20:00', brent: 74.3, wti: 70.57 },
      ],
    },
    {
      daysAgo: 4,
      headline: 'Mocne zamknięcie tygodnia na fali obaw o przestoje terminali eksportowych',
      brent: { price: 74.92, changeUsd: 1.45, changePct: 1.97, high: 75.28, low: 73.55 },
      wti: { price: 71.12, changeUsd: 1.32, changePct: 1.89, high: 71.48, low: 69.82 },
      direction: 'down',
      confidence: 'Średnia (56%)',
      targetRange: 'Brent 73.80 – 74.80 USD',
      summary:
        'Po gwałtownym rajdzie napędzanym czynnikiem pogodowym część premii za ryzyko może zostać szybko oddana wraz z przywracaniem pełnej przepustowości portów.',
      newsDrivers: [
        {
          title: 'Przejściowe opóźnienia załadunków w Zatoce Meksykańskiej podbiły ceny spotowe WTI',
          impact: 'bullish',
          source: 'MarineTraffic / Bloomberg',
        },
        {
          title: 'Operatorzy portów zapowiadają powrót do pełnych mocy operacyjnych w ciągu 48 godzin',
          impact: 'bearish',
          source: 'EIA',
        },
      ],
      aiCommentary:
        'Silny wzrost z końcówki tygodnia wynikał przede wszystkim z krótkoterminowego czynnika logistycznego oraz zamykania krótkich pozycji przed weekendem. Kurs Brent niemal dotknął 75,30 USD.\n\n• Czynniki pogodowe zazwyczaj dają krótkotrwały impuls cenowy — szybki powrót terminali do pracy może wywołać realizację zysków na początku nowego tygodnia.',
      series: [
        { label: '08:00', brent: 73.6, wti: 69.88 },
        { label: '10:00', brent: 73.92, wti: 70.2 },
        { label: '12:00', brent: 74.28, wti: 70.54 },
        { label: '14:00', brent: 74.65, wti: 70.86 },
        { label: '16:00', brent: 75.1, wti: 71.3 },
        { label: '18:00', brent: 74.88, wti: 71.08 },
        { label: '20:00', brent: 74.92, wti: 71.12 },
      ],
    },
  ];

  await fs.mkdir(UPLOADS_DIR, { recursive: true });

  const reports: DailyReport[] = [];
  for (const spec of specs) {
    const reportDate = formatOffsetDate(spec.daysAgo);
    const filename = `sample-chart-${reportDate}.svg`;
    const svg = buildBotStyleChartSvg(reportDate, spec.series, spec.brent.price, spec.wti.price);
    await fs.writeFile(path.join(UPLOADS_DIR, filename), svg, 'utf-8');

    const createdAt = new Date(Date.now() - spec.daysAgo * 86_400_000);
    createdAt.setHours(7, 30, 0, 0);

    reports.push({
      id: `demo-${reportDate}`,
      reportDate,
      createdAt: createdAt.toISOString(),
      source: 'demo',
      headline: spec.headline,
      brent: spec.brent,
      wti: spec.wti,
      spread: Number((spec.brent.price - spec.wti.price).toFixed(2)),
      forecast: {
        direction: spec.direction,
        confidence: spec.confidence,
        targetRange: spec.targetRange,
        horizon: '24–48h',
        summary: spec.summary,
        newsDrivers: spec.newsDrivers,
      },
      aiCommentary: spec.aiCommentary,
      chart: {
        imageUrl: `/api/uploads/${filename}`,
        caption: `Wykres sesyjny Brent / WTI (${reportDate})`,
        series: spec.series,
      },
    });
  }

  return reports;
}

let initPromise: Promise<StoreSchema> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

const GITHUB_REPO = (process.env.GITHUB_REPO || 'Szczuras/ropabrief').trim();
const GITHUB_DATA_BRANCH = (process.env.GITHUB_DATA_BRANCH || 'report-data').trim();
const GITHUB_STORE_FILE = 'store.json';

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

export async function rotateWebhookToken(): Promise<{ token: string; isEnvManaged: boolean }> {
  const envSecret = process.env.WEBHOOK_SECRET?.trim();
  if (envSecret) {
    return { token: envSecret, isEnvManaged: true };
  }
  const store = await ensureStore();
  store.webhookToken = `rb_${crypto.randomBytes(20).toString('hex')}`;
  await writeStore(store);
  return { token: store.webhookToken, isEnvManaged: false };
}

function sortReports(reports: DailyReport[]): DailyReport[] {
  return [...reports].sort((a, b) => {
    const dateDiff = b.reportDate.localeCompare(a.reportDate);
    if (dateDiff !== 0) return dateDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export async function listReports(): Promise<DailyReport[]> {
  const store = await ensureStore();
  return sortReports(store.reports);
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
  // Keep up to 30 reports total, and keep inline base64 charts on the latest 10 to stay well under GitHub's 1MB API limit
  store.reports = sortReports(store.reports)
    .slice(0, 30)
    .map((item, idx) => {
      if (idx >= 10 && item.chart?.imageUrl?.startsWith('data:image/')) {
        return {
          ...item,
          chart: {
            ...item.chart,
            imageUrl: undefined,
          },
        };
      }
      return item;
    });
  await writeStore(store);
  return report;
}

export async function deleteReport(id: string): Promise<boolean> {
  const store = await ensureStore();
  const prevLen = store.reports.length;
  store.reports = store.reports.filter((r) => r.id !== id);
  if (store.reports.length === prevLen) return false;
  await writeStore(store);
  return true;
}

export async function clearDemoReports(): Promise<number> {
  const store = await ensureStore();
  const before = store.reports.length;
  store.reports = store.reports.filter((r) => r.source !== 'demo');
  await writeStore(store);
  return before - store.reports.length;
}

export async function saveBase64ChartImage(input: string): Promise<string | undefined> {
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

  return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

export async function saveGeneratedSvgChart(
  reportDate: string,
  series: ChartPoint[],
  brentPrice: number,
  wtiPrice: number
): Promise<string> {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  const filename = `chart-${reportDate}-${crypto.randomBytes(4).toString('hex')}.svg`;
  const svg = buildBotStyleChartSvg(reportDate, series, brentPrice, wtiPrice);
  await fs.writeFile(path.join(UPLOADS_DIR, filename), svg, 'utf-8');
  return `/api/uploads/${filename}`;
}

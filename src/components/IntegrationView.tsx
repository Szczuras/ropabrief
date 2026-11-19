import { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import type { WebhookConfigInfo } from '../types';
import { formatShortDate, formatTime } from '../utils/format';

interface IntegrationViewProps {
  config: WebhookConfigInfo | null;
  onRotateToken: () => Promise<void>;
  onSendTestWebhook: () => Promise<void>;
  onGenerateLiveBriefing: () => Promise<void>;
  generatingLive: boolean;
}

type SnippetTab = 'python-multipart' | 'python-json' | 'curl';

export function IntegrationView({
  config,
  onRotateToken,
  onSendTestWebhook,
  onGenerateLiveBriefing,
  generatingLive,
}: IntegrationViewProps) {
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('python-multipart');
  const [rotating, setRotating] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const webhookUrl = config?.webhookUrl || `${window.location.origin}/api/webhook/report`;
  const token = config?.token || 'Ładowanie...';

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      await onRotateToken();
    } finally {
      setRotating(false);
    }
  };

  const handleTest = async () => {
    setSendingTest(true);
    try {
      await onSendTestWebhook();
    } finally {
      setSendingTest(false);
    }
  };

  const pythonMultipartCode = `import json, requests

# Wklej obok bot.send_photo(...) w swoim bocie Telegram
payload = {
    "headline": "Ropa Brent odbija po raporcie zapasów",
    "brent": {"price": 74.82, "changeUsd": 1.18, "changePct": 1.60},
    "wti": {"price": 70.94, "changeUsd": 1.04, "changePct": 1.49},
    "forecast": {
        "direction": "up",  # "up" | "down" | "neutral"
        "targetRange": "Brent 75.40 – 76.60 USD",
        "summary": "Krótka prognoza na podstawie dzisiejszych newsów.",
        "newsDrivers": [
            {"title": "Spadek zapasów ropy w USA (EIA)", "impact": "bullish", "source": "Reuters"}
        ],
    },
    "aiCommentary": gemini_commentary_text,
}

with open("chart.png", "rb") as chart_file:
    requests.post(
        "${webhookUrl}",
        headers={"Authorization": "Bearer ${token}"},
        data={"payload": json.dumps(payload)},
        files={"chart": ("chart.png", chart_file, "image/png")},
        timeout=15,
    )`;

  const pythonJsonCode = `import base64, requests

with open("chart.png", "rb") as f:
    chart_b64 = base64.b64encode(f.read()).decode("utf-8")

requests.post(
    "${webhookUrl}",
    headers={
        "Authorization": "Bearer ${token}",
        "Content-Type": "application/json",
    },
    json={
        "brent_price": 74.82,
        "brent_change_usd": 1.18,
        "brent_change_pct": 1.60,
        "wti_price": 70.94,
        "wti_change_usd": 1.04,
        "wti_change_pct": 1.49,
        "forecast_direction": "up",
        "forecast_summary": "Prognoza ceny z newsów...",
        "ai_commentary": gemini_commentary_text,
        "chart_base64": f"data:image/png;base64,{chart_b64}",
    },
    timeout=15,
)`;

  const curlCode = `curl -X POST "${webhookUrl}" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "headline": "Dzienny raport Brent i WTI",
    "brent": {"price": 75.10, "changeUsd": 0.64, "changePct": 0.86},
    "wti": {"price": 71.22, "changeUsd": 0.55, "changePct": 0.78},
    "forecast": {
      "direction": "up",
      "summary": "Umiarkowana presja wzrostowa po danych z rynku fizycznego."
    },
    "aiCommentary": "Komentarz wygenerowany przez Gemini API w Twoim bocie."
  }'`;

  const activeCode =
    snippetTab === 'python-multipart'
      ? pythonMultipartCode
      : snippetTab === 'python-json'
        ? pythonJsonCode
        : curlCode;

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
          Integracja z botem Telegram
        </h1>
        <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
          Wyślij gotowe dane Brent, WTI, wykres i komentarz Gemini API ze swojego bota na poniższy
          adres webhooka. Każdy odebrany raport natychmiast pojawi się w briefingu i archiwum.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Credentials + Quick tests */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#141921]">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Dane dostępowe webhooka
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {config?.lastReceivedAt
                ? `Ostatni raport z bota: ${formatShortDate(config.lastReceivedAt.slice(0, 10))} · ${formatTime(config.lastReceivedAt)}`
                : 'Oczekuje na pierwszy raport wysłany z Twojego bota.'}
            </p>

            {/* Webhook URL */}
            <div className="mt-5 space-y-1.5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Adres endpointu (POST)
              </label>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('url', webhookUrl)}
                  aria-label="Kopiuj adres webhooka"
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedKey === 'url' ? (
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Bearer Token */}
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Token autoryzacyjny (Bearer)
                </label>
                {!config?.isEnvManaged && (
                  <button
                    type="button"
                    onClick={handleRotate}
                    disabled={rotating}
                    className="inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-slate-600 transition-colors hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:text-white"
                  >
                    <RefreshCw className={`h-3 w-3 ${rotating ? 'animate-spin' : ''}`} />
                    <span>Zmień token</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                  {showToken ? token : '•'.repeat(Math.min(28, token.length))}
                </code>
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Ukryj token' : 'Pokaż token'}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('token', token)}
                  aria-label="Kopiuj token"
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedKey === 'token' ? (
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Quick Actions: Test Webhook + Live Gemini Briefing */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#141921]">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Szybki test odbioru
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Sprawdź, jak nowy raport z bota aktualizuje briefing i wykres — albo wygeneruj
              bieżący raport bezpośrednio przez Gemini API z wyszukiwaniem w Google.
            </p>

            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleTest}
                disabled={sendingTest}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{sendingTest ? 'Wysyłanie testu...' : 'Wyślij testowy raport bota'}</span>
              </button>

              <button
                type="button"
                onClick={onGenerateLiveBriefing}
                disabled={generatingLive}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {generatingLive
                    ? 'Pobieranie notowań i newsów...'
                    : 'Generuj bieżący briefing (Gemini)'}
                </span>
              </button>
            </div>
          </section>
        </div>

        {/* Right column: Code snippets + accepted fields */}
        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#141921]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Fragment do wklejenia w bocie
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Obsługiwane są zarówno pliki PNG (`multipart/form-data`), jak i czysty JSON.
                </p>
              </div>

              <button
                type="button"
                onClick={() => copyText('snippet', activeCode)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {copiedKey === 'snippet' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Skopiowano</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Kopiuj kod</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-4 flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
              {(
                [
                  { id: 'python-multipart', label: 'Python (PNG + JSON)' },
                  { id: 'python-json', label: 'Python (Base64)' },
                  { id: 'curl', label: 'cURL' },
                ] as Array<{ id: SnippetTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSnippetTab(tab.id)}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    snippetTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <pre className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800">
              <code>{activeCode}</code>
            </pre>

            {/* Supported schema overview */}
            <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800/80">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Obsługiwane pola webhooka
              </h3>
              <dl className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800/80">
                {[
                  {
                    field: 'brent / wti',
                    desc: 'Obiekt { price, changeUsd, changePct, high?, low? } albo płaskie pola brent_price, wti_price.',
                  },
                  {
                    field: 'forecast',
                    desc: 'Kierunek ("up" | "down" | "neutral"), targetRange, summary oraz lista newsDrivers.',
                  },
                  {
                    field: 'aiCommentary',
                    desc: 'Gotowy komentarz wygenerowany przez Gemini API w Twoim bocie (obsługuje akapity i punkty "• ").',
                  },
                  {
                    field: 'chart (plik / base64 / URL)',
                    desc: 'Plik obrazu PNG/JPG w polu multipart "chart" (lub "photo") albo chart_base64 / chart_url w JSON.',
                  },
                ].map((row) => (
                  <div
                    key={row.field}
                    className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-12 sm:gap-4"
                  >
                    <dt className="font-mono font-medium text-slate-900 sm:col-span-4 dark:text-slate-200">
                      {row.field}
                    </dt>
                    <dd className="text-slate-600 sm:col-span-8 dark:text-slate-400">
                      {row.desc}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

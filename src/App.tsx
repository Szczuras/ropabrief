import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  FileText,
  Moon,
  Plug,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react';
import { BriefingView } from './components/BriefingView';
import { HistoryView } from './components/HistoryView';
import { IntegrationView } from './components/IntegrationView';
import type { ActiveTab, DailyReport, WebhookConfigInfo } from './types';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('ropabrief-theme');
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<ActiveTab>('briefing');
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [webhookConfig, setWebhookConfig] = useState<WebhookConfigInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generatingLive, setGeneratingLive] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('ropabrief-theme', theme);
  }, [theme]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 3200);
  }, []);

  const loadData = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);
    setErrorMessage(null);

    try {
      const [reportsRes, configRes] = await Promise.all([
        fetch('/api/reports'),
        fetch('/api/webhook/config'),
      ]);

      if (!reportsRes.ok) {
        throw new Error('Nie udało się pobrać listy raportów z serwera.');
      }

      const reportsJson = (await reportsRes.json()) as { reports: DailyReport[] };
      const fetchedReports = reportsJson.reports ?? [];
      setReports(fetchedReports);
      setSelectedReportId((prev) => {
        if (prev && fetchedReports.some((r) => r.id === prev)) return prev;
        return fetchedReports[0]?.id ?? null;
      });

      if (configRes.ok) {
        const configJson = (await configRes.json()) as WebhookConfigInfo;
        setWebhookConfig(configJson);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Wystąpił błąd połączenia z serwerem.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const selectedReport = useMemo(() => {
    if (reports.length === 0) return null;
    return reports.find((r) => r.id === selectedReportId) ?? reports[0];
  }, [reports, selectedReportId]);

  const handleGenerateLive = async () => {
    setGeneratingLive(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/reports/generate-live', { method: 'POST' });
      const data = (await res.json()) as { report?: DailyReport; error?: string };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Nie udało się wygenerować aktualnego briefingu.');
      }
      await loadData(true);
      setSelectedReportId(data.report.id);
      setActiveTab('briefing');
      showToast('Wygenerowano aktualny briefing Brent i WTI.');
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Błąd generowania briefingu przez Gemini API.';
      setErrorMessage(msg);
    } finally {
      setGeneratingLive(false);
    }
  };

  const handleSendTestWebhook = async () => {
    setErrorMessage(null);
    try {
      const res = await fetch('/api/webhook/test', { method: 'POST' });
      const data = (await res.json()) as { report?: DailyReport; error?: string };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Błąd testowej wysyłki webhooka.');
      }
      await loadData(true);
      setSelectedReportId(data.report.id);
      setActiveTab('briefing');
      showToast('Odebrano testowy raport przez webhook bota.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Nie udało się przetestować webhooka.'
      );
    }
  };

  const handleRotateToken = async () => {
    setErrorMessage(null);
    try {
      const res = await fetch('/api/webhook/rotate-token', { method: 'POST' });
      if (!res.ok) throw new Error('Nie udało się wygenerować nowego tokenu.');
      await loadData(true);
      showToast('Wygenerowano nowy token autoryzacyjny webhooka.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Błąd rotacji tokenu.'
      );
    }
  };

  const handleDeleteReport = async (id: string) => {
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Nie udało się usunąć raportu.');
      await loadData(true);
      showToast('Usunięto wybrany raport z archiwum.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Wystąpił błąd podczas usuwania raportu.'
      );
    }
  };

  const handleClearDemo = async () => {
    setErrorMessage(null);
    try {
      const res = await fetch('/api/reports/clear-demo', { method: 'POST' });
      if (!res.ok) throw new Error('Nie udało się usunąć raportów przykładowych.');
      await loadData(true);
      showToast('Usunięto raporty przykładowe.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Błąd usuwania danych przykładowych.'
      );
    }
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof FileText }> = [
    { id: 'briefing', label: 'Briefing', icon: FileText },
    { id: 'history', label: 'Historia', icon: Clock },
    { id: 'integration', label: 'Integracja', icon: Plug },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827] dark:bg-[#0C0F14] dark:text-[#F3F4F6]">
      {/* Desktop Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 hidden border-b border-slate-200/80 bg-[#F7F8FA]/90 backdrop-blur-md md:block dark:border-slate-800/80 dark:bg-[#0C0F14]/90">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('briefing')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white"
          >
            RopaBrief
          </button>

          {/* Zone 2: Clean single-line text navigation links */}
          <nav aria-label="Nawigacja główna" className="flex items-center gap-7">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute right-0 -bottom-1 left-0 h-0.5 rounded-full bg-slate-900 dark:bg-white"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleGenerateLive}
              disabled={generatingLive}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{generatingLive ? 'Aktualizacja...' : 'Odśwież AI'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Top App Bar (48px) */}
      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-slate-200/80 bg-[#F7F8FA]/95 px-4 backdrop-blur-md md:hidden dark:border-slate-800/80 dark:bg-[#0C0F14]/95">
        <button
          type="button"
          onClick={() => setActiveTab('briefing')}
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white"
        >
          RopaBrief
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            aria-label="Odśwież listę raportów"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Przełącz na tryb jasny' : 'Przełącz na tryb ciemny'}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-6xl px-4 pt-4 pb-24 sm:px-6 md:pt-6 md:pb-14">
        {/* Desktop subtle utility bar (keeps top bar strictly 3-zone) */}
        <div className="mb-5 hidden items-center justify-between text-xs text-slate-500 md:flex dark:text-slate-400">
          <span>
            {webhookConfig
              ? `Raporty w bazie: ${webhookConfig.totalReports}`
              : 'Ładowanie danych briefingu...'}
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-slate-900 dark:hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Synchronizuj</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-slate-900 dark:hover:text-white"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Tryb jasny</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Tryb ciemny</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-xs font-medium underline underline-offset-4"
            >
              Zamknij
            </button>
          </div>
        )}

        {/* Loading skeleton */}
        {loading ? (
          <div className="space-y-6" aria-label="Ładowanie briefingu">
            <div className="flex gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 w-20 animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800"
                />
              ))}
            </div>
            <div className="h-9 w-2/3 animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800" />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <div className="grid grid-cols-2 gap-4">
                  <div className="h-32 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/80" />
                  <div className="h-32 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/80" />
                </div>
                <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/80" />
              </div>
              <div className="h-80 animate-pulse rounded-2xl bg-slate-200/70 lg:col-span-5 dark:bg-slate-800/80" />
            </div>
          </div>
        ) : activeTab === 'briefing' ? (
          selectedReport ? (
            <BriefingView
              reports={reports}
              selectedReport={selectedReport}
              onSelectReport={(id) => setSelectedReportId(id)}
              onOpenIntegration={() => setActiveTab('integration')}
            />
          ) : (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-8 text-center sm:p-12 dark:border-slate-800 dark:bg-[#141921]">
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Brak zapisanych raportów
              </h1>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
                Wyślij pierwszy raport ze swojego bota Telegram na webhook albo wygeneruj aktualny
                briefing rynkowy przez Gemini API.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('integration')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  <Plug className="h-4 w-4" aria-hidden="true" />
                  <span>Podłącz bota Telegram</span>
                </button>
                <button
                  type="button"
                  onClick={handleGenerateLive}
                  disabled={generatingLive}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 px-5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{generatingLive ? 'Generowanie...' : 'Generuj briefing (Gemini)'}</span>
                </button>
              </div>
            </section>
          )
        ) : activeTab === 'history' ? (
          <HistoryView
            reports={reports}
            selectedReportId={selectedReport?.id ?? null}
            onSelectAndOpen={(id) => {
              setSelectedReportId(id);
              setActiveTab('briefing');
            }}
            onDeleteReport={handleDeleteReport}
            onClearDemo={handleClearDemo}
          />
        ) : (
          <IntegrationView
            config={webhookConfig}
            onRotateToken={handleRotateToken}
            onSendTestWebhook={handleSendTestWebhook}
            onGenerateLiveBriefing={handleGenerateLive}
            generatingLive={generatingLive}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (56px, total sticky <= 104px < 15% viewport height) */}
      <nav
        aria-label="Nawigacja mobilna"
        className="pb-safe fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-[#141921]/95"
      >
        <div className="grid h-14 grid-cols-3 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-slate-950 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.75} aria-hidden="true" />
                <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Polite status toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-20 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg md:bottom-6 dark:bg-slate-100 dark:text-slate-950"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

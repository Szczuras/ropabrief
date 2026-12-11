import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  ExternalLink,
  FileText,
  Mail,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { BriefingView } from './components/BriefingView';
import { HistoryView } from './components/HistoryView';
import type { ActiveTab, BacktestSummary, DailyReport } from './types';
import { formatShortDate } from './utils/format';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('ropabrief-theme');
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function parseUrlState(): { tab: ActiveTab; reportParam: string | null } {
  if (typeof window === 'undefined') {
    return { tab: 'briefing', reportParam: null };
  }
  const params = new URLSearchParams(window.location.search);
  const tabParam = params.get('tab');
  const tab: ActiveTab = tabParam === 'historia' || tabParam === 'history' ? 'history' : 'briefing';
  const reportParam = params.get('raport')?.trim() || null;
  return { tab, reportParam };
}

function buildUrlSearch(tab: ActiveTab, reportDate: string | null, latestDate: string | null): string {
  const params = new URLSearchParams();
  if (tab === 'history') {
    params.set('tab', 'historia');
  } else if (reportDate && latestDate && reportDate !== latestDate) {
    params.set('raport', reportDate);
  }
  const qs = params.toString();
  return qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
}

export default function App() {
  const initialUrl = useMemo(() => parseUrlState(), []);
  const pendingReportParamRef = useRef<string | null>(initialUrl.reportParam);

  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialUrl.tab);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [backtest, setBacktest] = useState<BacktestSummary | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [slowLoad, setSlowLoad] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('ropabrief-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!loading) {
      setSlowLoad(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoad(true), 3500);
    return () => window.clearTimeout(timer);
  }, [loading]);

  const loadData = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);
    setErrorMessage(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);

    try {
      const reportsRes = await fetch('/api/reports', { signal: controller.signal });

      if (!reportsRes.ok) {
        throw new Error('Nie udało się pobrać listy raportów z serwera.');
      }

      const reportsJson = (await reportsRes.json()) as {
        reports: DailyReport[];
        backtest?: BacktestSummary;
      };
      const fetchedReports = reportsJson.reports ?? [];
      setReports(fetchedReports);
      setBacktest(reportsJson.backtest ?? null);
      setSelectedReportId((prev) => {
        const requested = pendingReportParamRef.current;
        if (requested) {
          pendingReportParamRef.current = null;
          const matched = fetchedReports.find(
            (r) => r.reportDate === requested || r.id === requested
          );
          if (matched) return matched.id;
        }
        if (prev && fetchedReports.some((r) => r.id === prev)) return prev;
        return fetchedReports[0]?.id ?? null;
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setErrorMessage(
          'Przekroczono czas oczekiwania na odpowiedź serwera (wybudzanie usługi). Spróbuj ponownie.'
        );
      } else {
        setErrorMessage(
          error instanceof Error ? error.message : 'Wystąpił błąd połączenia z serwerem.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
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

  const syncHistoryUrl = useCallback(
    (nextTab: ActiveTab, nextReportId: string | null, mode: 'push' | 'replace' = 'push') => {
      if (typeof window === 'undefined') return;
      const latestDate = reports[0]?.reportDate ?? null;
      const targetReport =
        reports.find((r) => r.id === nextReportId) ?? reports[0] ?? null;
      const nextUrl = buildUrlSearch(nextTab, targetReport?.reportDate ?? null, latestDate);
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl === currentUrl) return;
      if (mode === 'push') {
        window.history.pushState(null, '', nextUrl);
      } else {
        window.history.replaceState(null, '', nextUrl);
      }
    },
    [reports]
  );

  // Listen to browser Back / Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseUrlState();
      setActiveTab(parsed.tab);
      if (parsed.reportParam) {
        const matched = reports.find(
          (r) => r.reportDate === parsed.reportParam || r.id === parsed.reportParam
        );
        if (matched) {
          setSelectedReportId(matched.id);
        }
      } else if (reports[0]) {
        setSelectedReportId(reports[0].id);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [reports]);

  // Dynamic document title
  useEffect(() => {
    if (activeTab === 'history') {
      document.title = 'RopaBrief — Historia i kalibracja';
    } else if (selectedReport) {
      document.title = `RopaBrief — ${formatShortDate(selectedReport.reportDate)}`;
    } else {
      document.title = 'RopaBrief — Codzienny Briefing Ropy';
    }
  }, [activeTab, selectedReport]);

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    syncHistoryUrl(tab, selectedReport?.id ?? null, 'push');
  };

  const handleSelectReport = (id: string) => {
    setSelectedReportId(id);
    syncHistoryUrl('briefing', id, 'push');
  };

  const handleOpenFromHistory = (id: string) => {
    setSelectedReportId(id);
    setActiveTab('briefing');
    syncHistoryUrl('briefing', id, 'push');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof FileText }> = [
    { id: 'briefing', label: 'Briefing', icon: FileText },
    { id: 'history', label: 'Historia', icon: Clock },
  ];

  const isBlockingError = !loading && Boolean(errorMessage) && reports.length === 0;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827] dark:bg-[#0C0F14] dark:text-[#F3F4F6]">
      {/* Desktop Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 hidden border-b border-slate-200/80 bg-[#F7F8FA]/90 backdrop-blur-md md:block print:hidden dark:border-slate-800/80 dark:bg-[#0C0F14]/90">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => handleSelectTab('briefing')}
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
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSelectTab(item.id)}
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

          {/* Zone 3: Compact theme toggle + sync button */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Przełącz na tryb jasny' : 'Przełącz na tryb ciemny'}
              title={theme === 'dark' ? 'Tryb jasny' : 'Tryb ciemny'}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Odświeżanie...' : 'Odśwież'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Top App Bar (48px) */}
      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-slate-200/80 bg-[#F7F8FA]/95 px-4 backdrop-blur-md md:hidden print:hidden dark:border-slate-800/80 dark:bg-[#0C0F14]/95">
        <button
          type="button"
          onClick={() => handleSelectTab('briefing')}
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
      <main className="mx-auto max-w-6xl px-4 pt-4 pb-24 sm:px-6 md:pt-7 md:pb-14">
        {/* Non-blocking error banner (when cached reports are already visible) */}
        {errorMessage && !isBlockingError && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 print:hidden dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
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

        {/* Loading skeleton + cold-start notice */}
        {loading ? (
          <div className="space-y-6" aria-label="Ładowanie briefingu">
            {slowLoad && (
              <div
                role="status"
                className="flex items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#141921] dark:text-slate-300"
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-500" aria-hidden="true" />
                <span>
                  Serwer wybudza się po okresie bezczynności (Render Free Tier) — pobieranie danych może potrwać kilkanaście sekund.
                </span>
              </div>
            )}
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
        ) : isBlockingError ? (
          <section
            role="alert"
            className="rounded-2xl border border-rose-200/90 bg-white p-8 text-center sm:p-12 dark:border-rose-900/50 dark:bg-[#141921]"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="mt-4 font-display text-xl font-bold text-slate-900 dark:text-white">
              Nie udało się załadować raportów
            </h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
              {errorMessage}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void loadData(false)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Spróbuj ponownie</span>
              </button>
            </div>
          </section>
        ) : activeTab === 'briefing' ? (
          selectedReport ? (
            <BriefingView
              reports={reports}
              selectedReport={selectedReport}
              onSelectReport={handleSelectReport}
            />
          ) : (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-8 text-center sm:p-12 dark:border-slate-800 dark:bg-[#141921]">
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Brak zapisanych raportów
              </h1>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
                Aplikacja oczekuje na pierwszy dzienny raport modelu Oil Quant.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  disabled={refreshing}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{refreshing ? 'Sprawdzanie...' : 'Sprawdź nowe raporty'}</span>
                </button>
              </div>
            </section>
          )
        ) : (
          <HistoryView
            reports={reports}
            backtest={backtest}
            selectedReportId={selectedReport?.id ?? null}
            onSelectAndOpen={handleOpenFromHistory}
          />
        )}

        {/* Compact Methodology Colophon & Disclaimer Footer */}
        <footer className="mt-10 border-t border-slate-200/80 pt-5 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
          <details className="group mb-3 print:hidden">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
              <span className="transition-transform group-open:rotate-90" aria-hidden="true">
                ▸
              </span>
              <span>Metodologia i kod źródłowy</span>
            </summary>
            <div className="mt-3 max-w-3xl space-y-2 rounded-xl border border-slate-200/80 bg-white/80 p-4 leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-[#141921]/80 dark:text-slate-300">
              <p>
                Silnik <strong className="font-semibold text-slate-800 dark:text-slate-100">Oil Quant</strong> pobiera 5 lat dziennych notowań (ICE Brent, NYMEX WTI, DXY, S&amp;P 500, VIX, US10Y) i buduje 26 przyczynowych cech rynkowych oraz 5 sygnałów sentymentu z nagłówków energetycznych.
              </p>
              <p>
                Prognozy dla horyzontów 5D i 10D wyznacza regresja kwantylowa <strong className="font-semibold text-slate-800 dark:text-slate-100">LightGBM (P10 / P50 / P90)</strong> oraz klasyfikator kierunkowy wspierany wyszukiwaniem historycznych analogów reżimu (RAG bez lookahead bias). Kalibrację weryfikuje kroczący backtest typu <em>Purged Walk-Forward</em> (okno 504 sesji, purge ≥10 dni, koszt 5 bps).
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                <a
                  href="https://github.com/Szczuras/ropabrief"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-3 transition-colors hover:text-slate-950 dark:text-slate-200 dark:decoration-slate-700 dark:hover:text-white"
                >
                  <span>GitHub: RopaBrief (Frontend &amp; API)</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href="https://github.com/Szczuras/oil-quant-rag-engine"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-3 transition-colors hover:text-slate-950 dark:text-slate-200 dark:decoration-slate-700 dark:hover:text-white"
                >
                  <span>GitHub: Oil Quant RAG Engine</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </details>
          <p className="leading-relaxed">
            Notowania futures ICE Brent i NYMEX WTI · Model ilościowy Oil Quant + RAG · Materiał ma charakter wyłącznie informacyjny i nie stanowi porady inwestycyjnej.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-200/70 pt-3 dark:border-slate-800/70">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Projekt i realizacja:{' '}
                <strong className="font-semibold text-slate-700 dark:text-slate-200">
                  Miłosz Szczurek
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <a
                href="https://www.linkedin.com/in/mi%C5%82osz-szczurek-547546236/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-slate-600 underline decoration-slate-300 underline-offset-3 transition-colors hover:text-slate-950 dark:text-slate-300 dark:decoration-slate-700 dark:hover:text-white"
              >
                <span>LinkedIn</span>
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span>Propozycje ulepszeń lub kontakt:</span>
              <a
                href="mailto:miloszszczrk@gmail.com?subject=RopaBrief%20%E2%80%94%20kontakt%20%2F%20propozycja%20ulepsze%C5%84"
                className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-3 transition-colors hover:text-slate-950 dark:text-slate-200 dark:decoration-slate-700 dark:hover:text-white"
              >
                <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>miloszszczrk@gmail.com</span>
              </a>
            </div>
          </div>
        </footer>
      </main>

      {/* Mobile Fixed Bottom Tab Bar (56px, total sticky <= 104px < 15% viewport height) */}
      <nav
        aria-label="Nawigacja mobilna"
        className="pb-safe fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md md:hidden print:hidden dark:border-slate-800 dark:bg-[#141921]/95"
      >
        <div className="grid h-14 grid-cols-2 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleSelectTab(item.id)}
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
    </div>
  );
}

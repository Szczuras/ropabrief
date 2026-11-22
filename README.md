# RopaBrief

A minimalist, institutional-style Polish web dashboard for daily **ICE Brent** and **NYMEX WTI** crude oil quantitative briefings, powered by the [Oil Quant RAG Engine](https://github.com/Szczuras/oil-quant-rag-engine).

**Live deployment:** https://ropabrief.onrender.com

## Highlights

- **Clean Read-Only Editorial UI (2 Tabs — `Briefing` & `Historia`):** Built with React 19, TypeScript, and Tailwind CSS v4 with full Light/Dark theme support and mobile-first ergonomics.
- **Interactive SVG Price & Quantile Fan Chart (`TrendChart.tsx`):** Zero-bloat custom SVG chart plotting 30 trading days of Brent/WTI closes, layered WTI `P10–P90` / `P25–P75` forecast cones (`5 dni` & `2 tyg.`), a dedicated Brent–WTI spread view, touch-drag scrubbing, and keyboard navigation (`←`/`→`).
- **Multi-Horizon Quant & RAG Context (`BriefingView.tsx`):** Visualizes `P10–P50–P90` interval bars with spot markers, macro/volatility indicators (`RSI-14`, 20D realized volatility, 5D DXY/WTI moves), zero-lookahead historical regime analogs, and categorized news catalysts with external links.
- **Calibration & Walk-Forward Verification (`HistoryView.tsx`):** Separates historical out-of-sample purged walk-forward validation (`directional_accuracy`, `coverage_80` vs. 80% nominal, `pinball_loss`) from live session tracking (`T+5` full-horizon & `T+1` interim evaluation).
- **Zero-Database Permanent Persistence (`server/store.ts`):** Syncs lightweight JSON metadata (`store.json`) and decoupled chart PNG assets (`charts/*.png`) to the `report-data` branch via GitHub Contents API, with write-through caching on `/api/uploads/:filename` to survive Render free-tier container restarts.

## Architecture

```text
GitHub Actions (oil-quant-rag-engine, daily 19:00 UTC)
   │  POST /api/webhook/report (Bearer auth, multipart JSON + PNG)
   ▼
Express + TypeScript Server (Render)
   ├── Persist chart PNG ──▶ GitHub report-data:charts/<file>.png (+ local write-through cache)
   ├── Persist metadata  ──▶ GitHub report-data:store.json (up to 30 reports + backtest summary)
   └── Serve SPA + API   ──▶ GET /api/reports · GET /api/uploads/:filename · GET /api/health
```

## Local Development

```bash
npm ci
npm run lint     # TypeScript type-check (tsc --noEmit)
npm run build    # Production Vite bundle -> dist/
npm run dev      # Local Express + Vite dev server on http://localhost:3000
```

## Environment Variables

| Variable | Description |
|---|---|
| `WEBHOOK_SECRET` | Required bearer token (≥32 chars) for `POST /api/webhook/report` (fails closed with `503` if unset) |
| `GITHUB_TOKEN` | Fine-Grained PAT scoped strictly to the persistence repo (`Contents: Read & write`; protect `master` via branch rulesets) |
| `GITHUB_REPO` | Target repository for persistence (default: `Szczuras/ropabrief`) |
| `GITHUB_DATA_BRANCH` | Persistence branch name (default: `report-data`) |
| `PORT` | Server port (default: `3000`) |

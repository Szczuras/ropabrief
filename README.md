# RopaBrief

Polish web dashboard for daily **ICE Brent** and **NYMEX WTI** crude oil quantitative briefings, fed by [oil-quant-rag-engine](https://github.com/Szczuras/oil-quant-rag-engine).

**Live site:** https://ropabrief.onrender.com

## Overview

- **Two-tab read-only UI (`Briefing` & `Historia`):** React 19, TypeScript, and Tailwind CSS v4 with light/dark theme toggle and responsive mobile layout.
- **Interactive SVG fan chart (`src/components/TrendChart.tsx`):** Custom SVG chart plotting 30 trading days of Brent/WTI closes, `P10–P90` / `P25–P75` forecast cones (`5 dni` & `2 tyg.`), Brent–WTI spread view, touch scrubbing, and keyboard navigation (`←`/`→`).
- **Multi-horizon quant & RAG view (`src/components/BriefingView.tsx`):** `P10–P50–P90` range bars with spot markers, macro/volatility stats (`RSI-14`, 20D realized volatility, 5D DXY/WTI moves), historical regime analogs, and news drivers with source links.
- **Walk-forward calibration & history (`src/components/HistoryView.tsx`):** Separates out-of-sample purged walk-forward metrics (`directional_accuracy`, `coverage_80`, `pinball_loss`) from live session tracking (`T+5` & `T+1`).
- **Stateless Render persistence (`server/store.ts`):** Stores report metadata (`store.json`) and chart PNGs (`charts/*.png`) on the `report-data` branch via GitHub Contents API with local write-through caching on `/api/uploads/:filename`.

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

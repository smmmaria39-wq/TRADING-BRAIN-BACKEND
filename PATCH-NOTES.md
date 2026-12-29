# TRADING_BRAIN backend integration patch

## Updated existing files
- `server.js`
- `src/services/connector.service.js`
- `src/database/connector.repository.js`
- `src/services/notification.service.js`

## Added files
- `src/database/analysis.repository.js`
- `src/services/market-analysis.service.js`
- `tests/brain/market-analysis.service.test.js`

## What this patch changes
- Adds a real connector list/heartbeat status to the dashboard overview response.
- Starts descriptive market analysis after MT5 candle batches are stored.
- Calculates EMA 20/50, RSI 14, MACD 12/26/9, ATR 14 and ADX 14 for completed M5/M15 data.
- Persists analysis snapshots under `analysis/{symbol}/{timeframe}/{candleId}`.
- Persists explicit `ANALYSIS_ONLY` / `NO_CANDIDATE` decision audit records. This does not invent candidate signals or execute trades.
- Adds connector registration and analysis-completed notifications for the Activity page.
- Returns the analytics response fields expected by the existing dashboard (`summary`, `equityCurve`, `bySymbol`).
- Provides `GET /api/v1/analysis/:symbol` through the existing analysis route.

## Important
- The system remains PAPER-only.
- The existing strategy/decision and virtual-position engines are not automatically activated by this patch. No live or simulated order is created by the new descriptive analysis service.
- Existing Firebase records are not deleted or renamed. New analysis records use the existing `analysis` root and existing `decisions/{symbol}` root.
- Keep all existing Railway environment variables. No new environment variable is required by this patch.

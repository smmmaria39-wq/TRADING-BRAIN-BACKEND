# TRADING_BRAIN

**PAPER-only market-data analysis and virtual-trading backend.**

TRADING_BRAIN is a Node.js/Express backend using Firebase Realtime Database through Firebase Admin. The MT5 connector is a market-data and heartbeat bridge; this backend documentation does not authorize broker order execution.

## Operating boundaries and current status

- The supported operating mode is `PAPER`; non-PAPER mode is rejected by risk and simulation components.
- The documented market inputs are EURUSD, GBPUSD and XAUUSD on M5 and M15. Instrument availability still depends on connector data and configured metadata.
- Timeframe confirmation components require both timeframes to agree before they can confirm a candidate.
- Only completed candles should be used for analysis.
- Virtual account, position and trade-history records are separate from broker account records.
- Simulated fills use explicitly injected spread and slippage models; the backend must not invent missing instrument economics.
- A $10 virtual balance is supported as an account value, but a candidate can be rejected as `NO_TRADE` when the minimum simulated size exceeds its configured risk budget.

### Integration limitation

The current `MarketAnalysisService` performs descriptive M5/M15 analysis and persists an `ANALYSIS_ONLY` / `NO_CANDIDATE` audit record. It does **not** yet invoke the complete strategy-to-decision-to-risk-to-paper-position lifecycle. The `BrainEngine` and `PaperTradingEngine` components exist, but complete server startup wiring and end-to-end market-update orchestration remain unfinished. Passing unit tests does not establish that lifecycle integration.

## Technology and requirements

- Node.js 22.x (see `package.json`)
- npm 10 or newer
- Express 5
- Firebase Admin SDK / Firebase Realtime Database
- Node.js built-in test runner

## Install and run

```bash
npm install
npm test
npm run check
npm start
```

`npm start` uses Node's `--env-file-if-exists` support. For production, configure environment variables in the hosting provider rather than committing a `.env` file.

## Environment configuration

Use `.env.example` as the authoritative list of supported variable names. Production requires the Firebase project/database credentials, connector authentication secret, dashboard authentication settings and allowed origins specified there. Set the mode explicitly to PAPER where the corresponding setting is used. Never commit `.env`, Firebase private keys, connector secrets or dashboard credentials.

## API and health

API routes are mounted under `/api/v1`. Existing route groups cover health, connector, market data, analysis, decisions, trades, account, analytics, dashboard and settings. Consult `src/api/routes/` and controller implementations for the exact methods and response shapes; this README does not claim that every dashboard response is fully reconciled end to end.

Health endpoints, where mounted, are `GET /health` and `GET /api/v1/health`. Verify the actual deployment response after configuration.

## Database separation

The canonical path helpers are in `src/database/database.schema.js`. The principal PAPER records include:

```text
account/virtual/
positions/virtual/{positionId}/
trades/virtual/
market_data/{symbol}/{timeframe}/{candleId}/
analysis/{symbol}/{timeframe}/{candleId}/
decisions/{symbol}/{decisionId}/
performance/summary/
```

Broker account records must not be merged into the virtual ledger. Use repository modules rather than constructing Firebase paths independently. Do not add duplicate roots without an explicit schema migration.

## Simulation configuration principles

Risk fraction, maximum risk, minimum/maximum size, volume step, units-per-lot or tick economics, stop distance, exposure caps, position limits, spread assumptions and slippage assumptions must be explicitly configured. Missing or invalid required metadata should fail closed. The minimum simulated size must fit inside the configured risk budget; otherwise return `NO_TRADE` with zero size. Account growth must not bypass risk limits.

## Deployment notes

Configure the host with the required environment variables and a Node.js 22 runtime. Use the repository's existing start command and health-check configuration. A successful HTTP startup or health response confirms service availability only; it does not confirm that market analysis, decision generation or virtual position management is fully integrated.

## Test coverage

Run `npm test` to execute the automated unit/integration tests. Current test groups cover:

- Decision coordinator timeframe agreement, rejection and in-flight duplicate handling.
- Descriptive market analysis persistence and insufficient candle history.
- Risk gates, exposure, drawdown, stop validation, PAPER-only mode and minimum-size rejection for a $10 virtual account.
- Virtual account balance/equity arithmetic and persistence.
- Simulated spread/slippage, multiple virtual positions, position lifecycle and recovery.
- Strategy output validation and completed-candle/timeframe handling.

These tests use fixtures and mocks; they are not a historical market backtest, broker execution test, Firebase production test or proof of full end-to-end orchestration.

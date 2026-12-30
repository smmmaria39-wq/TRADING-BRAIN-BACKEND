# TRADING_BRAIN

**PAPER-only market analysis, historical replay framework and virtual trading backend.**

TRADING_BRAIN is the backend service for the MT5 market-data connector and the separate web dashboard. It runs on Node.js and Express, is deployed on Railway, and uses Firebase Realtime Database through Firebase Admin.

> **Operating boundary:** This project is documented and configured for PAPER simulation only. The MT5 connector transports market data and account/connection status. It must not place live broker orders.

## 1. Current operating boundaries

- Operating mode: `PAPER` only.
- Supported instruments and timeframes are controlled by the existing configuration and allowlist.
- Only completed, validated market candles should be used for analysis and replay.
- M5/M15 confirmation must follow the configured timeframe rules.
- Virtual balances, positions and simulated trade history must remain separate from broker account records.
- Missing instrument economics, tick values, contract sizes, currency conversion, spread/slippage assumptions, strategy scoring or risk configuration must cause a safe rejection/NO_TRADE. Do not guess these values.
- Historical replay must process candles chronologically and must not expose future candles to a decision made on an earlier candle.

## 2. Technology

- Node.js 22
- Express
- Firebase Admin SDK
- Firebase Realtime Database
- Railway
- Node.js built-in test runner

## 3. Installation and commands

Install dependencies:

```bash
npm install
```

Run locally:

```bash
npm start
```

Run tests:

```bash
npm test
```

Check the server entry-point syntax:

```bash
npm run check
```

The `check` script checks `server.js` only; it is not a substitute for checking every changed module or running the tests.

## 4. Environment configuration

Create a private `.env` file using the variable names documented in `.env.example`.

Production requires the existing environment configuration, including:

- `APP_NAME`
- `NODE_ENV`
- `PORT`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_DATABASE_URL`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `CONNECTOR_API_SECRET`
- `DASHBOARD_USERNAME`
- `DASHBOARD_PASSWORD_HASH`
- `ALLOWED_ORIGINS`

The production environment must use:

```env
NODE_ENV=production
DEFAULT_MODE=PAPER
DEFAULT_TIMEFRAMES=M5,M15
```

Never commit `.env` or expose Firebase private keys, connector secrets or dashboard credentials.

## 5. Startup and health

Start the service with:

```bash
npm start
```

Railway starts it with:

```bash
npm run start:production
```

Startup initializes configuration, Firebase Admin, the Realtime Database connection, API services and the HTTP listener. A successful startup log confirms that the service started; it does **not** prove that a complete market-data-to-decision-to-simulation lifecycle is functioning.

Health endpoints:

```text
GET /health
GET /api/v1/health
```

Railway health-check path:

```text
/health
```

## 6. API route groups

All API routes use the `/api/v1` prefix.

| Route group | Responsibility |
|---|---|
| `/health` | Backend health |
| `/connector` | Connector registration, market-data transport and heartbeat |
| `/market` | Market candle data |
| `/analysis` | Market analysis information |
| `/decisions` | Decision records |
| `/trades` | Simulated trade records |
| `/account` | Virtual account |
| `/analytics` | Simulation and performance analytics |
| `/dashboard` | Dashboard overview |
| `/settings` | Backend settings |

Authentication and request validation apply to the relevant endpoints.

## 7. Brain and simulation flow

The intended PAPER workflow is:

1. Receive authenticated connector data.
2. Validate symbol, timeframe, candle chronology, OHLC relationships, completeness, freshness and quote data.
3. Store valid market data using the existing database repositories.
4. Analyse completed M5/M15 data and evaluate configured strategy evidence.
5. Produce `BUY`, `SELL` or `NO_TRADE` only when required evidence and configuration are present.
6. Apply account, position, exposure, drawdown and safety checks.
7. Persist the decision and its evidence.
8. If a valid, fully configured candidate passes all safety gates, simulate it in the virtual account.
9. Mark virtual positions from subsequent market data, evaluate configured exit rules, update the virtual account and persist closed-trade and analytics records.

The workflow above describes the intended architecture, not a claim that every stage has been verified end-to-end. In particular, the server wiring, strategy scoring/configuration, position lifecycle and historical replay integration must be tested together before treating the system as operational.

## 8. Historical market replay

The historical replay framework is intended to:

- Load historical candles over a defined symbol/timeframe/date range.
- Validate candles and enforce chronological ordering.
- Reject duplicate, malformed, incomplete or out-of-order inputs.
- Evaluate each candle using only information available up to that candle.
- Use PAPER simulated execution rather than broker order placement.
- Record equity and performance statistics from the simulated account.

A replay framework or passing unit tests do not establish historical profitability. A credible backtest also requires explicit strategy parameters, instrument metadata, spread, commission, slippage, swap/financing assumptions, session rules and deterministic entry/exit rules. Results should identify the exact dataset and assumptions used.

## 9. Firebase data and recovery

Firebase Realtime Database is accessed through Firebase Admin on the backend only. Existing canonical paths are defined by `src/database/database.schema.js` and must be reused rather than creating duplicate roots.

The documented structure includes:

```text
system/
  status/

settings/
  brain/

connector/
  {connectorId}/

market_data/
  {symbol}/
    {timeframe}/

analysis/
  {symbol}/
    {timeframe}/

decisions/
  {symbol}/
    {decisionId}/

commands/
  {connectorId}/

account/
  virtual/

positions/
  virtual/

performance/
  summary/

controls/

analytics/
logs/
notifications/
```

Repository safeguards are intended to support validation, duplicate prevention, historical retrieval and virtual-account recovery/reconciliation. These safeguards still require integration tests against the actual Railway Firebase project, including restart/recovery scenarios and concurrent writes.

## 10. Testing and validation

Run:

```bash
npm test
```

The test suite uses Node's built-in test runner and local fixtures/mocks. It covers selected Brain, market-analysis, strategy/timeframe, risk, account and simulation behaviours.

Interpret results carefully:

- Passing unit tests confirm only the tested code paths and fixtures.
- They do not prove the entire production lifecycle.
- They do not constitute a historical backtest using a verified market dataset.
- They do not prove Railway/Firebase recovery under production conditions.
- They do not certify profitability or broker execution.

Before deployment, run the complete test suite on the exact combined project, perform module syntax checks, and test the full PAPER workflow using a controlled historical dataset and a non-production Firebase environment.

## 11. Operational safety

- Keep the backend in PAPER mode.
- Do not add live broker execution to this project.
- Treat the connector as a data bridge, not a decision engine.
- Never expose credentials in logs or source control.
- Reject stale, malformed, conflicting or incomplete market data.
- Reject candidates when required strategy evidence, instrument metadata or risk configuration is missing.
- Keep virtual account data separate from broker account data.
- Preserve decision and simulation audit history.
- Use graceful shutdown when Railway stops or restarts the service.

---

**Project:** TRADING_BRAIN  
**Runtime:** Node.js 22  
**Hosting:** Railway  
**Database:** Firebase Realtime Database  
**Operating mode:** PAPER only

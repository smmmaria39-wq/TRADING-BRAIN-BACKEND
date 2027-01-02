# TRADING-BRAIN Backend

> **Broker execution:** see BROKER-SETUP.md. Statements below that it is disabled are outdated.

Node.js 22 / Express 5 backend for market-data processing, analysis, decision auditing, PAPER virtual trading, broker-account intake, connector monitoring and mode-scoped execution contracts.

> **Runtime status:** the backend has a mode-aware broker command pipeline, risk checks, durable command state, connector acknowledgement/result handling, canonical broker snapshot persistence and command reconciliation. Automated contract tests cover the command lifecycle and risk guardrails. This does not replace a compiled MT5 terminal test or prove strategy profitability. Application readiness and permission to trade are reported separately; broker execution stays blocked until every mode-specific gate passes.
## 1. Operating modes

### PAPER

PAPER is the implemented virtual-trading workflow.

- Uses the virtual account, virtual positions and virtual trade history.
- Keeps simulated records separate from broker-reported account data.
- Uses the PAPER risk configuration and the PAPER brain/decision/execution service wiring.
- Does not submit orders to a broker.

Canonical virtual data paths:

- `account/virtual`
- `positions/virtual`
- `trades/virtual`

### DEMO

DEMO is the required validation mode for broker execution. The backend's broker service evaluates completed M5/M15 candles, applies directional and volatility rules, evaluates existing and proposed risk, persists a durable command, exposes claim/acknowledgement/result APIs, and reconciles command status against broker-reported positions/orders/deals. Account snapshots are persisted both to the canonical mode/account path and the connector-scoped compatibility path.

A source-level implementation and passing unit/contract tests are not proof of a successful broker order. Verify the connector compiles in MetaEditor and run the end-to-end cases in `BROKER-SETUP.md` on a DEMO account before relying on it. The system must remain fail-closed if a connector/account snapshot, metadata, risk policy, explicit control state, or execution permission is missing.

### LIVE

LIVE is not certified or trading-ready in this repository. Do not enable LIVE execution based only on successful startup or the presence of a configuration option.

Before LIVE can be considered, the system needs a completed and tested DEMO execution lifecycle, explicit operator approval, a configured LIVE risk policy, verified connector/account binding, fresh broker state, complete instrument and volume economics, emergency-stop behavior, durable command processing, broker reconciliation and restart recovery.

## 2. Mode configuration

The active mode is read from `DEFAULT_MODE`. The runtime also reads mode-specific enablement settings, including `DEMO_EXECUTION_ENABLED`, `LIVE_EXECUTION_ENABLED` and `PAPER_EXECUTION_ENABLED`.

- Change mode values only through the deployment environment under the operator's control.
- Source-code patches must not silently modify or deploy environment variables.
- Do not enable LIVE as part of a code repair or documentation update.
- A configured mode is not the same as a mode being ready.
- Process health, connector health, account readiness, risk readiness and execution readiness are separate states.

The current `brain.config.js` marks DEMO and LIVE risk policies as not configured until explicit policy inputs are supplied and validated. Do not invent risk limits, confidence weights or instrument economics to make readiness appear green.

## 3. System responsibilities

TRADING-BRAIN is intended to own market analysis, decision generation, risk approval, durable command creation, audit history and readiness controls.

The companion MT5 connector is responsible for maintaining its broker/terminal session, reporting broker account and market state, polling and validating backend commands, submitting approved orders to MT5, and reporting broker-side order/deal/position outcomes.

The backend must distinguish these lifecycle states:

1. A trading decision was generated.
2. A risk check was performed and approved.
3. A durable command was created.
4. The connector claimed and acknowledged the command.
5. The connector submitted an order to the broker.
6. The broker accepted, rejected, partially filled or filled the order.
7. The backend received broker truth and reconciled it against its records.

A created or acknowledged command is **not** a filled trade. A successful HTTP response is **not** proof of broker execution. The backend must not invent fills, prices, positions or P&L.

## 4. Database compatibility and path map

The database schema helpers document the following canonical roots and mode-separated paths. Existing PAPER paths must remain unchanged, and broker records must never be written into the PAPER virtual ledger.

| Path | Purpose |
|---|---|
| `system/status` | Runtime and readiness status. |
| `settings/brain` | Brain settings. |
| `controls` | Runtime/operator control state. |
| `connector/{connectorId}` | Registered connector, heartbeat and account-binding metadata. |
| `market_data/{symbol}/{timeframe}` | Market data. |
| `analysis/{symbol}/{timeframe}` | Analysis records. |
| `decisions/{symbol}/{decisionId}` | Decision audit records, including mode/schema metadata where written. |
| `commands/{connectorId}` | Durable connector command lifecycle. |
| `account/virtual` | PAPER virtual account only. |
| `positions/virtual` | PAPER virtual positions only. |
| `trades/virtual` | PAPER simulated trade history only. |
| `account/broker/{mode}/{accountId}` | Canonical mode/account-scoped broker-account path defined by the schema helpers. |
| `positions/broker/{mode}/{accountId}/{positionId}` | Canonical broker-position path defined by the schema helpers. |
| `orders/broker/{mode}/{accountId}/{orderId}` | Canonical broker-order path defined by the schema helpers. |
| `deals/broker/{mode}/{accountId}/{dealId}` | Canonical broker-deal path defined by the schema helpers. |
| `reconciliation/{mode}/{accountId}` | Canonical broker reconciliation path defined by the schema helpers. |
| `performance/summary`, `analytics`, `logs`, `notifications` | Existing performance, analytics, log and notification domains. |

### Important account-path compatibility note

The canonical broker snapshot is `account/broker/{mode}/{accountId}`. For compatibility with the existing connector/dashboard contract, the same validated snapshot is also mirrored to `broker_accounts/{connectorId}`. Readers prefer the canonical path and fall back to the legacy record during migration. Existing legacy broker commands under `broker_commands/{connectorId}` are copied non-destructively into `commands/{connectorId}` when broker lifecycle operations run; the old records are retained. PAPER commands remain distinguished by `mode: PAPER` and `simulationOnly: true`.

On each accepted broker snapshot, the connector service materializes current positions and pending orders under the canonical broker paths and retains recent deals by stable ticket. The API reconciliation endpoint reads the canonical command store (plus legacy records for compatibility) and persists its latest summary under `reconciliation/{mode}/{accountId}`. A successful write still needs to be verified against actual broker snapshots in DEMO.

No bulk rewrite of the existing database is performed by this patch. Legacy broker commands are bridged non-destructively when a broker lifecycle operation runs; historical PAPER records are not rewritten. Schema-version metadata supports compatibility but does not prove that every historical record has been migrated.

## 5. Connector and broker-account contract

Broker-account information must be associated with the authenticated, registered connector and the configured execution mode/account binding.

Account snapshots should preserve broker-reported values and validate, at minimum:

- Connector identity and registration.
- Account identity and expected mode/account type.
- Currency and finite numeric balance/equity values.
- Margin and free-margin values when supplied.
- A valid, non-future receive timestamp and an acceptable freshness window.
- Consistent mode and account binding across connector registration, snapshot and command.

For the current server readiness check, the existing account intake record is read from `broker_accounts/{connectorId}` and checked for `verified`, connector/account identity, mode, expected account type and timestamp. DEMO expects a DEMO account type; LIVE expects a REAL account type.

Broker `balance`, `equity`, `margin` and `freeMargin` are broker-reported values. Never substitute virtual-account values or infer missing broker values.

The connector must not send broker passwords or terminal credentials to backend APIs or Firebase. Keep the broker session and terminal credentials inside the connector's secured runtime. Authenticate connector requests independently from dashboard/operator requests.

## 6. Risk and instrument-data requirements

Risk calculations must use explicit, validated inputs. Do not guess:

- Tick size and tick value.
- Contract size.
- Account and instrument currency conversion.
- Minimum/maximum volume and volume step.
- Commission, spread, slippage and swap assumptions.
- Stop-distance and broker execution constraints.

If an input required for a calculation is absent, stale, invalid or inconsistent, the affected calculation and execution path must be blocked with a clear reason.

PAPER has its own configured simulation policy. DEMO and LIVE require explicit, complete and validated mode-specific risk policies. The broker-mode risk policy is considered configured only when all required mode-specific policy inputs pass validation; missing values remain a real readiness blocker, not a warning to bypass.

Emergency-stop policy must also be explicit. In particular, whether activating the emergency stop only blocks new orders or also closes existing positions must be defined and approved before production use.

## 7. Readiness and monitoring

The startup log reports process readiness separately from trading readiness:

- `[TRADING_BRAIN] Readiness: READY` means Firebase was verified and the HTTP listener started.
- `[TRADING_BRAIN] Trading Readiness: READY|NOT_READY` reflects the stricter mode-specific readiness gates.
- `Execution remains blocked: ...` lists the real blockers when trading readiness is not satisfied.

The trading gates include configured mode, connector and heartbeat, fresh account snapshot, validated risk policy, explicit emergency-stop state, and mode-specific execution permission. `READY` for the process is not permission to trade; the health API's readiness details must be checked before arming DEMO or LIVE execution.

## 8. API and authentication

The backend uses the `/api/v1` API namespace. `server.js` initializes and mounts the existing route groups for `auth`, `health`, `connector`, `market`, `analysis`, `decisions`, `trades`, `account`, `analytics`, `dashboard`, and `settings`, plus the authenticated `/controls/pause`, `/controls/resume`, `/controls/stop`, and `/controls/clear-stop` operations.

- Dashboard/operator authentication and connector authentication are separate concerns.
- Connector-only operations validate the registered connector identity and its mode/account binding.
- The connector route group includes command claim, acknowledgement, execution result, account snapshot, symbol metadata, and reconciliation operations.
- An HTTP success response means the requested API operation was accepted; it does not prove that a broker filled an order.
- API registration and service wiring are covered by source inspection and command lifecycle contract tests; full HTTP-to-MT5 acceptance still requires a running DEMO terminal.

## 9. Installation and commands

### Requirements

- Node.js `>=22 <23`
- npm `>=10`

Install dependencies:

```bash
npm install
```

Run locally:

```bash
npm start
```

Run in production:

```bash
npm run start:production
```

Run tests:

```bash
npm test
```

Run the configured syntax check:

```bash
npm run check
```

Note: the current `npm run check` script checks `server.js` only. It is not a full-project lint or syntax-validation command.

The deployment warning:

`npm warn config production Use --omit=dev instead.`

is an npm configuration warning. It is separate from trading-readiness blockers such as connector, account, risk and emergency-stop readiness.

Configure secrets and environment variables in the deployment environment. Never commit broker credentials, Firebase private keys or terminal passwords to the repository.

## 10. Acceptance checklist

Before enabling DEMO execution, verify the full runtime—not only the source tests:

1. Confirm `settings/brain.enabled` is explicitly `true` and `controls.emergencyStop` is explicitly `false`; missing control state is treated as stopped.
2. Confirm DEMO-specific risk-policy variables are present and validated. The code does not invent missing risk limits.
3. Confirm connector heartbeat, account snapshot, and each supported symbol's complete broker metadata are fresh.
4. Compile the supplied MT5 connector in MetaEditor and enable `InpAllowDemoTrading` only on a DEMO terminal.
5. Test successful and rejected orders, partial fills, expired/duplicate commands, terminal disconnects, stale snapshots, backend restarts, and reconciliation discrepancies.
6. Confirm canonical paths and compatibility mirrors agree; do not edit or delete legacy records manually as part of this code patch.
7. Keep LIVE disabled until DEMO acceptance is documented and a separate LIVE policy and operator approval exist.

`[TRADING_BRAIN] Readiness: READY` describes that the backend process has initialized and its HTTP listener is running. The separate `Trading Readiness` log and health API report mode-specific trading gates. `Readiness: READY` must never be interpreted as permission to send a broker order.

## 11. Known limitations and safety statement

This repository contains PAPER simulation support and a source-implemented DEMO/LIVE broker command workflow with risk gates and reconciliation. End-to-end terminal execution is not certified until the supplied MT5 connector is compiled and the acceptance cases above pass on a real terminal; LIVE remains gated by explicit risk configuration and operator approval.

Still requires external/runtime verification:

- The supplied MT5 connector must compile in MetaEditor and submit orders successfully on a DEMO terminal.
- Partial-fill and reconnect/restart behavior must be validated against actual broker responses.
- Production Firebase writes, canonical/legacy mirrors, and reconciliation must be checked with fresh live DEMO snapshots.
- LIVE mode is not certified or automatically enabled by these fixes.
- No strategy profitability is implied.

No trading system can guarantee profits. The objective of the remaining work is to make the system's behavior observable, testable, risk-controlled and operationally correct—not to promise a particular trading outcome.

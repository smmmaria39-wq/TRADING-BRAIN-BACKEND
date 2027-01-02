# TRADING-BRAIN Backend

> **Broker execution:** see BROKER-SETUP.md. Statements below that it is disabled are outdated.

Node.js 22 / Express 5 backend for market-data processing, analysis, decision auditing, PAPER virtual trading, broker-account intake, connector monitoring and mode-scoped execution contracts.

> **Current implementation status:** the repository can start in `DEMO` mode and collect connector/account information, but the current source does **not** provide an end-to-end DEMO broker-order workflow. Broker-order command creation and the execution-manager broker workflow are explicitly disabled, and the non-PAPER risk engine is not wired into broker execution. A successful process start is not proof that the trading system is ready to trade.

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

DEMO is the intended first broker-validation mode. The backend can run with `DEFAULT_MODE=DEMO`, register/monitor a connector and receive broker-account snapshots. However, **DEMO broker execution is not yet complete in this checkout**.

Current source limitations include:

- The full Brain/risk/command service stack is initialized only for PAPER.
- The broker-mode readiness check reports `RISK_ENGINE_NOT_WIRED_TO_BROKER_EXECUTION`.
- `CommandManager.createTradeCommand()` rejects broker-order command creation.
- `ExecutionManager.createApprovedTradeCommand()` rejects broker-order execution in the current workflow.
- Account snapshots accepted by `AccountManager` are held in its in-memory broker-snapshot map; the connector service also writes the existing intake record under `broker_accounts/{connectorId}`. Durable restart-safe rehydration into the account manager and a single fully integrated broker-account lifecycle still need verification/implementation.

Therefore, DEMO mode currently supports parts of the connector/account contract and readiness monitoring, but must not be described as a completed broker-trading mode.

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

The current connector service still reads/writes the existing intake record at:

`broker_accounts/{connectorId}`

The schema helper also defines the newer canonical account path:

`account/broker/{mode}/{accountId}`

These paths are **not interchangeable**. Do not assume that defining a path helper means all account writes, reads, restart recovery and dashboard queries have been migrated or wired to it. Any future integration must preserve existing connector/account records and deliberately bridge or migrate data without deleting or overwriting historical records.

The broker position/order/deal/reconciliation paths are defined by schema helpers. Their existence does not, by itself, prove that the MT5 connector currently writes complete broker lifecycle records to them.

No database migration is performed by this documentation update. Historical PAPER records must not be rewritten. Schema-version metadata supports compatibility; it does not prove that historical records have been migrated.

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

PAPER has its own configured simulation policy. DEMO and LIVE require explicit, complete and validated mode-specific risk policies. The current repository marks those broker-mode policies as not configured; this is a real readiness blocker, not a warning to bypass.

Emergency-stop policy must also be explicit. In particular, whether activating the emergency stop only blocks new orders or also closes existing positions must be defined and approved before production use.

## 7. Readiness and monitoring

The backend distinguishes process startup from trading readiness. Current broker-mode readiness checks include connector state, account snapshot state, risk wiring, emergency-stop settings and execution permission.

The Railway startup log may report:

`BOT HAS SUCCESSFULLY STARTED`

while also reporting:

`Readiness: NOT_READY`

and blockers such as:

- `CONNECTOR_NOT_READY`
- `ACCOUNT_NOT_READY`
- `RISK_NOT_READY`
- `EMERGENCYSTOP_NOT_READY`

This means the Node process has started, but one or more trading gates are not satisfied. It must not be interpreted as authorization to place trades.

The current source explicitly reports `RISK_ENGINE_NOT_WIRED_TO_BROKER_EXECUTION` for non-PAPER readiness. Resolve the underlying service wiring and policy requirements; do not suppress the readiness reason to make the dashboard display READY.

## 8. API and authentication

The backend uses the `/api/v1` API namespace. Existing routes, request/response contracts, identifiers, authentication boundaries and database paths must be preserved when making targeted repairs.

- Dashboard/operator authentication and connector authentication are separate concerns.
- Dashboard endpoints should remain read-only unless a route is explicitly designed and authorized for a control operation.
- Connector-only operations must validate the registered connector identity and its mode/account binding.
- Route registration alone does not prove that a controller has a working service behind it.
- A response such as `SERVICE_OPERATION_UNAVAILABLE` means the requested service operation is not wired or available; it must not be documented as a successful capability.

For an accurate endpoint inventory, inspect the route registrations and the service container in the exact deployed checkout. This README intentionally does not claim that every broker operation is currently exposed and operational.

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

## 10. Required completion and acceptance work

The following work is still required before claiming a working DEMO broker-trading system:

1. **Complete mode-aware service wiring:** initialize and connect the analysis, decision, account, risk, safety, command and execution services for DEMO without breaking PAPER.
2. **Complete broker risk approval:** configure and validate an explicit DEMO risk policy and connect every required risk manager to the broker execution path.
3. **Complete durable command lifecycle:** support safe creation, authorization, expiry, idempotency, claiming, acknowledgement, rejection, retry policy and terminal result reporting for broker commands.
4. **Complete MT5 execution:** the connector must validate commands and submit the approved BUY/SELL operation to MT5, then report the broker's actual response.
5. **Complete broker-state reporting:** report account snapshots, open positions, orders and deals with stable broker identifiers and timestamps.
6. **Complete persistence and restart recovery:** ensure accepted snapshots and execution lifecycle state survive backend/connector restarts, and that the in-memory account cache is safely rehydrated from the canonical durable source.
7. **Complete reconciliation:** compare backend command/order/deal/position records with broker truth and record discrepancies without fabricating or silently discarding state.
8. **Complete emergency-stop behavior:** define, implement and test its effect on new orders and existing positions.
9. **Complete end-to-end DEMO acceptance:** test successful orders, rejected orders, partial fills, duplicate commands, expired commands, disconnects, stale account data, restarts, reconciliation drift and emergency-stop activation.
10. **Only then assess LIVE:** require separate explicit approval and LIVE-specific policy/configuration. DEMO success is necessary evidence, not an automatic LIVE authorization.

## 11. Known limitations and safety statement

This repository currently contains PAPER simulation support, connector/account intake and monitoring pieces, mode-scoped database schema helpers, and parts of the broker integration contract. It does **not** currently establish a complete DEMO or LIVE MT5 trading workflow.

In particular, this checkout does not prove:

- That the MT5 connector can successfully submit broker orders.
- That broker commands can be created and executed end to end.
- That non-PAPER risk approval is wired to execution.
- That every broker account/position/order/deal record is durably persisted and restored after restart.
- That reconciliation is fully connected to live broker state.
- That LIVE mode is safe, enabled, certified or ready.
- That deployment or Firebase production integration has passed end-to-end testing.
- That any strategy is profitable.

No trading system can guarantee profits. The objective of the remaining work is to make the system's behavior observable, testable, risk-controlled and operationally correct—not to promise a particular trading outcome.

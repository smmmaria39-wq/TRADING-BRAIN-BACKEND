# TRADING-BRAIN Backend

Node.js / Express backend for market analysis, decision auditing, PAPER simulation and a mode-scoped command/account contract for a separately implemented MT5 connector.

## Operating modes

- **PAPER** uses the existing virtual account, virtual positions and simulated trade history. These records remain isolated under `account/virtual`, `positions/virtual` and `trades/virtual`.
- **DEMO** is the intended first broker-validation mode. Broker-reported account snapshots, positions, orders and deals use mode/account-scoped paths. A valid backend contract does not by itself mean the MT5 connector can place or reconcile broker orders.
- **LIVE** is a configured runtime mode only. It is not certified or considered trading-ready by this repository. A connector/account binding, explicit approvals, fresh broker state, instrument economics, risk approval, emergency-stop policy, reconciliation and demo acceptance evidence are still required. Missing gates must fail closed.

The configured mode is read from `DEFAULT_MODE`; do not change deployed environment values as part of a source-code patch. Startup success and a healthy process do not prove trading readiness.

## Responsibilities

TRADING-BRAIN is the decision authority. A future/companion MT5 connector is the execution and observation bridge: it should execute only durable, authenticated, unexpired commands and report broker truth. The backend must not report a trade as filled merely because a command was created or acknowledged.

## Database compatibility and path map

| Existing canonical path | Purpose / compatibility rule |
|---|---|
| `system/status` | Runtime and readiness status. |
| `settings/brain` | Brain settings. |
| `connector/{connectorId}` | Registered connector, heartbeat and account binding metadata. |
| `market_data/{symbol}/{timeframe}` | Existing market data remains unchanged. |
| `analysis/{symbol}/{timeframe}` | Existing analysis records remain unchanged. |
| `decisions/{symbol}/{decisionId}` | Decision audit with schema version and execution mode metadata. |
| `commands/{connectorId}` | Durable connector command lifecycle. |
| `account/virtual` | PAPER-only virtual balance/equity; never write broker values here. |
| `positions/virtual` and `trades/virtual` | PAPER-only simulated position and closed-trade records. |
| `performance/summary`, `controls`, `analytics`, `logs`, `notifications` | Existing roots retained. |

Added mode/account-scoped broker records below existing domain roots:

- `account/broker/{mode}/{accountId}` — broker snapshots.
- `positions/broker/{mode}/{accountId}/{positionId}` — broker positions.
- `orders/broker/{mode}/{accountId}/{orderId}` — broker orders.
- `deals/broker/{mode}/{accountId}/{dealId}` — broker deals.
- `reconciliation/{mode}/{accountId}` — reconciliation results and drift audit.

Historical PAPER records are not rewritten. A migration is not performed by this patch. Schema version fields are forward-compatibility metadata, not a claim that all historical data has been migrated.

## Account and risk-state rules

- Account snapshots are validated for mode, account identity, currency, finite balance/equity and timestamps.
- Broker snapshots must be associated with the authenticated registered connector and configured account binding.
- Broker `balance`, `equity`, `margin` and `freeMargin` remain broker-reported values; no values are inferred when absent.
- Missing instrument tick values, contract sizes, currency conversion inputs or broker volume rules must not be guessed. Any calculation that requires missing inputs must be blocked by the relevant risk gate.
- PAPER balances and P&L continue to use the virtual ledger only.

## API and monitoring

Existing `/api/v1` routes and dashboard authentication boundaries should be retained. Dashboard endpoints are read-only. Connector authentication is separate from dashboard/operator authentication. Health reporting distinguishes process health, trading readiness and connector/account readiness; `READY` must not be inferred from process liveness alone.

The exact exposed endpoints depend on the route registrations and injected service implementations in this checkout. A controller returning `SERVICE_OPERATION_UNAVAILABLE` means the corresponding service wiring is not configured; it is not proof of a working endpoint.

## Setup and tests

Requirements are defined in `package.json` (Node.js `>=22 <23`, npm `>=10`). Install dependencies in your own environment, configure the existing environment variables there, then run:

```bash
npm test
npm run check
```

Do not place broker passwords or terminal credentials in backend API payloads or Firebase. Keep deployment secrets in the deployment environment and connector broker session local to the connector.

## Known limitations

This source patch establishes and tests contracts; it does **not** certify end-to-end MT5 execution, broker-side order placement, LIVE readiness, Firebase production connectivity, or deployment. The connector is a separate follow-up deliverable. Full readiness requires integration tests with a registered connector and a DEMO broker account, reconciliation/restart tests, and review of every unresolved safety policy.

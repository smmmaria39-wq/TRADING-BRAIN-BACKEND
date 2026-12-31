# Patch notes — final backend batch (E–H)

## Scope

Updated the 25 requested paths covering account state, database/persistence, API controllers, monitoring/reconciliation, tests and documentation. Original project layout and the existing PAPER canonical paths were retained. No deployment or environment-variable changes were made.

## Account state

- Account validation now distinguishes PAPER virtual accounts from DEMO/LIVE broker snapshots.
- Broker snapshots require mode and account identity consistency, registered connector identity, and an expected account binding.
- Balance/equity monitors expose separate broker-snapshot acceptance methods; these do not write broker values into the virtual ledger.
- Instrument metadata validation accepts only supplied values and flags invalid/incomplete paired tick economics.

## Database and persistence

- Documented schema version 2 and a path mapping while retaining `account/virtual`, `positions/virtual`, `trades/virtual`, connector, market-data, analysis, decision and command roots.
- Added mode/account-scoped broker account, position, order, deal and reconciliation path builders.
- Added safe idempotency-claim helper and preserved transaction support in the database wrapper.
- Connector repository now preserves existing records, supports explicit account binding, and rejects silent binding changes.
- Decision records carry schema/mode metadata, validate candidate parameters, and reserve candidates atomically by symbol/mode.
- Trade repository retains PAPER APIs and adds distinct broker lifecycle storage/listing methods.

## API, monitoring and jobs

- Account and trade controllers distinguish virtual PAPER data from broker-mode data.
- Decision APIs validate mode and retain connector identity checks for connector-only actions.
- Dashboard output labels effective mode/readiness without implying readiness.
- Health response separates process, trading and connector readiness.
- Connector and heartbeat monitors expose registration, binding, heartbeat freshness and account/market freshness signals.
- Reconciliation scheduling uses an in-process overlap guard and supports broker reconciliation when that service is provided; otherwise it retains PAPER ledger reconciliation.

## Tests and documentation

- Added broker-account validation/binding tests and regression assertions for canonical PAPER path isolation, mode validation and instrument metadata.
- Updated README to document operating modes, path mapping, readiness limitations, and local test commands.

## Compatibility and migration

- No database migration was run. Existing PAPER records are not rewritten.
- New broker records are stored under mode/account-scoped paths to avoid mixing DEMO/LIVE broker truth with PAPER virtual data.
- New optional methods do not establish that the route/service container wires them into production. Existing injected services must implement operations before those endpoints can provide broker data.

## Verification evidence

- JavaScript syntax checks were run against every changed `.js` file.
- The five requested test files were run with Node's test runner where possible.
- Full suite results and any failures are reported with the delivered archive; dependencies or Firebase credentials unavailable in the execution environment prevent claiming live integration success.
- No deployment was performed; environment values were left unchanged.

## Unresolved gates (not guessed)

- Connector-side command claim, MT5 order placement and broker event reporting require the separate connector implementation.
- Broker account registration/binding must be configured and authenticated in the actual runtime.
- Instrument tick value, contract size, volume step/min/max, commission, spread, slippage, swap and currency conversion remain broker-provided inputs; absent required inputs must block affected sizing/execution.
- LIVE remains uncertified until the approved demo acceptance criteria, explicit live approval, readiness gates, reconciliation/restart handling and emergency-stop policy are evidenced.
- This patch does not define whether emergency stop should close existing positions; that policy remains unresolved pending explicit approval.

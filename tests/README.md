# TRADING-BRAIN test suite

These tests follow the six test groups specified for the backend:

- `brain/` — decision orchestration, M5/M15 agreement, idempotency and database-path contract.
- `timeframes/` — completed candle filtering, required history and timeframe confirmation.
- `strategies/` — strategy results, registry behaviour and malformed output rejection.
- `risk/` — exposure, drawdown, stop-distance and fail-closed PAPER gates.
- `account/` — virtual account validation, realized P&L and unrealized equity aggregation.
- `simulation/` — simulated fill assumptions, virtual position lifecycle, exits and virtual-ledger recovery.

Run from the backend project root with Node.js and the project's ESM configuration:

```sh
node --test tests/*/*.test.js
```

The tests use Node's built-in `node:test` and `node:assert/strict`; no test framework dependency is required.

The database-path contract test intentionally checks that active-candidate reservations do not create an undocumented top-level `active_candidates/` path. The current `src/database/decisions.repository.js` still uses that path, so this test is expected to fail until that repository is corrected to use the documented `decisions/{symbol}` hierarchy atomically.

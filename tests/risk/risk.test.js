// ===============================================
// File: tests/risk/risk.test.js
// Purpose: Verify exposure, drawdown, stop-distance and fail-closed PAPER risk gates.
// ===============================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { ExposureManager } from '../../src/risk/exposure.manager.js';
import { DrawdownManager } from '../../src/risk/drawdown.manager.js';
import { StopLossManager } from '../../src/risk/stop-loss.manager.js';
import { SafetyGuard } from '../../src/risk/safety.guard.js';
import { PositionLimits } from '../../src/risk/position.limits.js';
import { RiskEngine } from '../../src/risk/risk.engine.js';
import { LotSizeManager } from '../../src/risk/lot-size.manager.js';

const passGuard = { assertAllowed: async () => ({ allowed: true }) };

test('exposure manager enforces portfolio and per-symbol caps', () => {
  const manager = new ExposureManager({ maxPortfolioExposure: 100, maxSymbolExposure: 60 });
  const positions = [{ status: 'OPEN', symbol: 'EURUSD', exposure: 40 }, { status: 'CLOSED', symbol: 'GBPUSD', exposure: 500 }];
  assert.equal(manager.evaluate({ positions, symbol: 'EURUSD', proposedExposure: 15 }).allowed, true);
  const blocked = manager.evaluate({ positions, symbol: 'EURUSD', proposedExposure: 25 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.reasons.includes('SYMBOL_EXPOSURE_LIMIT'));
});

test('drawdown manager detects breach and invokes configured pause callback', async () => {
  let paused = false;
  const manager = new DrawdownManager({ maximumDrawdownFraction: 0.2, pause: async () => { paused = true; } });
  assert.equal(manager.evaluate({ peakEquity: 1000, currentEquity: 850 }).breached, false);
  const result = await manager.enforce({ peakEquity: 1000, currentEquity: 800 });
  assert.equal(result.breached, true);
  assert.equal(paused, true);
});

test('stop-loss manager validates direction and configured distance', () => {
  const manager = new StopLossManager({ maximumStopDistance: 0.01 });
  assert.equal(manager.validate({ direction: 'LONG', entryPrice: 1.1, stopLoss: 1.095 }).valid, true);
  assert.ok(manager.validate({ direction: 'LONG', entryPrice: 1.1, stopLoss: 1.105 }).reasons.includes('STOP_ON_WRONG_SIDE'));
  assert.ok(manager.validate({ direction: 'SHORT', entryPrice: 1.1, stopLoss: 1.2 }).reasons.includes('STOP_DISTANCE_OUT_OF_RANGE'));
});

test('safety guard fails closed when controls or readiness dependencies are unavailable', async () => {
  const guard = new SafetyGuard({ mode: 'PAPER' });
  const result = await guard.evaluate({});
  assert.equal(result.allowed, false);
  assert.ok(result.reasons.includes('CONTROLS_UNAVAILABLE'));
  await assert.rejects(guard.assertAllowed({}), error => error.code === 'SAFETY_GATE_BLOCKED');
});

test('risk engine accepts configured DEMO and LIVE modes and blocks invalid market data before sizing', async () => {
  const deps = { safetyGuard: passGuard, lotSizeManager: { calculate: () => ({ allowed: true, size: 1 }) }, exposureManager: new ExposureManager({ maxPortfolioExposure: 100, maxSymbolExposure: 100 }), drawdownManager: new DrawdownManager({ maximumDrawdownFraction: 0.5, pause: async () => {} }), positionLimits: new PositionLimits({ maxOpenPositions: 5 }), stopLossManager: new StopLossManager({ maximumStopDistance: 0.1 }), dataQualityCheck: async () => false, exposureCalculator: async () => 10 };
  const modeCaps = { maxAggregateRisk: 0.02, maxInstrumentRisk: 0.01, maxTotalMargin: 0.25, maxInstrumentMargin: 0.15 };
  assert.equal(new RiskEngine({ ...deps, ...modeCaps, mode: 'DEMO' }).mode, 'DEMO');
  assert.equal(new RiskEngine({ ...deps, ...modeCaps, mode: 'LIVE' }).mode, 'LIVE');
  assert.throws(() => new RiskEngine({ ...deps, mode: 'LIVE' }), /explicitly configured/);
  const engine = new RiskEngine(deps);
  const result = await engine.evaluate({ candidate: { symbol: 'EURUSD', direction: 'BULLISH', entryPrice: 1.1, stopLoss: 1.09 }, account: { peakEquity: 1000, equity: 1000 }, marketData: {}, controls: { mode: 'PAPER' } });
  assert.equal(result.allowed, false);
  assert.equal(result.size, 0);
  assert.ok(result.reasons.includes('DATA_QUALITY_FAILED'));
});


test('10 USD virtual account rejects a minimum size that exceeds its risk budget', () => {
  const sizing = new LotSizeManager({ riskFraction: 0.01, unitsPerLot: 100000, minimumSize: 0.01, maximumSize: 10, sizeStep: 0.01 });
  const result = sizing.calculate({ virtualEquity: 10, entryPrice: 1.1, stopLoss: 1.09 });
  assert.equal(result.allowed, false);
  assert.equal(result.size, 0);
  assert.equal(result.reason, 'MINIMUM_SIZE_EXCEEDS_RISK_BUDGET');
});

test('sizing does not increase volume when equity rises if the configured risk budget and stop loss constrain it', () => {
  const sizing = new LotSizeManager({ riskFraction: 0.01, unitsPerLot: 100000, minimumSize: 0.01, maximumSize: 1, sizeStep: 0.01 });
  const small = sizing.calculate({ virtualEquity: 100, entryPrice: 1.1, stopLoss: 1.09 });
  const larger = sizing.calculate({ virtualEquity: 200, entryPrice: 1.1, stopLoss: 1.09 });
  assert.equal(small.allowed, false);
  assert.equal(larger.allowed, false);
});

test('backtest execution remains PAPER-only and rejects an unconfigured starting balance', async () => {
  const { PaperTradingEngine } = await import('../../src/simulation/paper-trading.engine.js');
  const engine=Object.create(PaperTradingEngine.prototype);engine.positions={list:async()=>[]};engine.account={snapshot:()=>({equity:10})};
  await assert.rejects(engine.runHistoricalBacktest({candles:[{timestamp:1,open:1,high:2,low:0.5,close:1}],evaluate:async()=>null}),/initial virtual equity/);
});

test('account mode validation rejects unknown broker mode and missing broker identity', async () => {
  const { validateAccount } = await import('../../src/account/account.validator.js');
  const base = { accountId:'broker-1', currency:'USD', balance:100, equity:100, broker:'MT5', accountType:'DEMO', mode:'DEMO', createdAt:new Date().toISOString(), updatedAt:new Date().toISOString() };
  assert.equal(validateAccount(base, {mode:'DEMO'}).valid, true);
  assert.equal(validateAccount({...base, broker:''}, {mode:'DEMO'}).valid, false);
  assert.equal(validateAccount({...base, mode:'PAPER'}, {mode:'DEMO'}).valid, false);
  const live = {...base, accountType:'REAL', mode:'LIVE'};
  assert.equal(validateAccount(live, {mode:'LIVE'}).valid, true);
});

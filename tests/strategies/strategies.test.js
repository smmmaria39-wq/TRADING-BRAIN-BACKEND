// ===============================================
// File: tests/strategies/strategies.test.js
// Purpose: Verify registered strategy outputs and rejection of malformed strategy results.
// ===============================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { StrategyRegistry } from '../../src/strategies/strategy.registry.js';
import { StrategyEngine } from '../../src/strategies/strategy.engine.js';
import { validateStrategyResult } from '../../src/strategies/strategy.validator.js';
import { TrendStrategy } from '../../src/strategies/trend.strategy.js';
import { BreakoutStrategy } from '../../src/strategies/breakout.strategy.js';
import { ReversalStrategy } from '../../src/strategies/reversal.strategy.js';
import { PriceActionStrategy } from '../../src/strategies/price-action.strategy.js';

const registryWith = (name, strategy) => new StrategyRegistry().register(name, strategy);

test('trend strategy emits a validated directional result from supplied trend evidence', () => {
  const result = new TrendStrategy().evaluate({ features: { trend: { direction: 'UPTREND', strength: 'STRONG' } } });
  assert.equal(result.status, 'SIGNAL');
  assert.equal(result.direction, 'BULLISH');
  assert.equal(validateStrategyResult(result, { strategyName: 'TREND' }).valid, true);
});

test('breakout strategy requires confirmed breakout evidence', () => {
  const strategy = new BreakoutStrategy();
  const accepted = strategy.evaluate({ features: { breakout: { status: 'BREAKOUT_CONFIRMED', direction: 'BULLISH', confirmedByClose: true } } });
  const rejected = strategy.evaluate({ features: { breakout: { status: 'BREAKOUT_CONFIRMED', direction: 'BULLISH', confirmedByClose: false } } });
  assert.equal(accepted.status, 'SIGNAL');
  assert.equal(rejected.status, 'NO_SIGNAL');
});

test('reversal and price-action strategies require configured pattern names', () => {
  const reversal = new ReversalStrategy({ acceptedPatternNames: ['ENGULFING'] });
  const rev = reversal.evaluate({ features: { structure: { direction: 'UPTREND' }, candles: { patterns: [{ name: 'ENGULFING', direction: 'BEARISH' }] } } });
  assert.equal(rev.direction, 'BEARISH');
  const priceAction = new PriceActionStrategy({ acceptedPatternNames: ['PIN_BAR'] });
  const pa = priceAction.evaluate({ features: { priceAction: { patterns: [{ name: 'PIN_BAR', direction: 'BULLISH' }] } } });
  assert.equal(pa.status, 'SIGNAL');
  assert.equal(pa.direction, 'BULLISH');
});

test('strategy engine requires configured agreement and rejects malformed outputs', () => {
  const registry = registryWith('TREND', { evaluate: () => ({ strategy: 'TREND', status: 'SIGNAL', direction: 'BULLISH', evidence: [], evaluatedAt: new Date().toISOString() }) });
  const engine = new StrategyEngine({ registry, enabledStrategies: ['TREND'], minimumAgreement: 1 });
  assert.equal(engine.evaluate({}).status, 'SIGNAL');
  const badRegistry = registryWith('BROKEN', { evaluate: () => ({ status: 'SIGNAL', direction: 'BULLISH' }) });
  const badEngine = new StrategyEngine({ registry: badRegistry, enabledStrategies: ['BROKEN'], minimumAgreement: 1 });
  assert.throws(() => badEngine.evaluate({}), /Invalid strategy output/);
});

test('registry rejects duplicates and unknown strategies', () => {
  const registry = registryWith('TREND', new TrendStrategy());
  assert.throws(() => registry.register('TREND', new TrendStrategy()), /Duplicate/);
  assert.throws(() => registry.get('UNKNOWN'), /Unknown strategy/);
});

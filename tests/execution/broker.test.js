// Safety limits and reconciliation for broker execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRisk } from '../../src/execution/broker/risk.js';
import { decide } from '../../src/execution/broker/rules.js';
import { loadBrokerPolicy } from '../../src/config/broker-policy.js';
import { BrokerTradingService } from '../../src/execution/broker/broker-trading.service.js';

const meta = { tickSize: 0.00001, tickValuePerLot: 1, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, point: 0.00001, marginPerLot: 220 };
const input = (extra = {}) => ({
  policy: loadBrokerPolicy('DEMO', {}), symbol: 'EURUSD', stopDistance: 0.001, dayStartEquity: 10000,
  account: { equity: 10000, margin: 0, freeMargin: 10000, positions: [] }, metadata: { EURUSD: meta }, ...extra
});

test('sizes to 0.5% risk', () => {
  const result = evaluateRisk(input());
  assert.equal(result.volume, 0.5);
  assert.ok(result.riskAmount <= 50.000001);
});

test('blocks on daily loss, unprotected position and duplicate symbol', () => {
  const account = { equity: 9790, margin: 0, freeMargin: 9790 };
  assert.deepEqual(evaluateRisk(input({ account })).reasons, ['DAILY_LOSS_LIMIT']);
  const unprotected = { ...input().account, positions: [{ symbol: 'EURUSD', type: 0, priceOpen: 1.1, stopLoss: 0, volume: 1 }] };
  assert.deepEqual(evaluateRisk(input({ account: unprotected })).reasons, ['POSITION_WITHOUT_STOP_LOSS']);
  assert.deepEqual(evaluateRisk(input({ reserved: [{ symbol: 'EURUSD', riskAmount: 10 }] })).reasons, ['SYMBOL_ALREADY_HAS_A_TRADE']);
});

test('LIVE has no default limits', () => {
  assert.equal(loadBrokerPolicy('LIVE', {}).configured, false);
  assert.equal(loadBrokerPolicy('DEMO', {}).configured, true);
});

test('timeframes must agree', () => {
  const up = { close: 2, ema20: 1.5, ema50: 1, rsi14: 60, macdHistogram: 1, atr14: 0.001, adx14: 30 };
  const down = { close: 1, ema20: 1.5, ema50: 2, rsi14: 40, macdHistogram: -1, atr14: 0.001, adx14: 30 };
  assert.equal(decide(up, up).direction, 'BUY');
  assert.equal(decide(down, down).direction, 'SELL');
  assert.equal(decide(up, down).direction, null);
  assert.equal(decide({ ...up, adx14: 10 }, up).direction, null);
});

test('a lost result becomes UNKNOWN, then is resolved from broker evidence', async () => {
  let clock = Date.now();
  const data = {};
  const database = { async transaction(path, update) { const next = update(data[path] ?? null); if (next !== undefined) data[path] = next; return { value: data[path] }; } };
  const service = new BrokerTradingService({ mode: 'DEMO', policy: loadBrokerPolicy('DEMO', {}), database, clock: () => clock });
  const command = status => ({ accountId: 'a', symbol: 'EURUSD', status, claimedAt: new Date(clock).toISOString() });
  data['broker_commands/c'] = { one: command('CLAIMED'), two: command('CLAIMED') };
  clock += 61_000;
  await service.onAccountSnapshot('c', { accountId: 'a', equity: 1 });
  assert.equal(data['broker_commands/c'].one.status, 'UNKNOWN');
  await service.onAccountSnapshot('c', { accountId: 'a', equity: 1, recentDeals: [{ comment: 'TB-one' }] });
  assert.equal(data['broker_commands/c'].one.status, 'FILLED');
  clock += 10 * 60_000;
  await service.onAccountSnapshot('c', { accountId: 'a', equity: 1 });
  assert.equal(data['broker_commands/c'].two.status, 'REJECTED');
});

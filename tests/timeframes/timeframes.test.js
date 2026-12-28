// ===============================================
// File: tests/timeframes/timeframes.test.js
// Purpose: Verify completed-candle selection, minimum history and strict M5/M15 agreement.
// ===============================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { TimeframeManager } from '../../src/timeframes/timeframe.manager.js';
import { M5Engine } from '../../src/timeframes/m5.engine.js';
import { M15Engine } from '../../src/timeframes/m15.engine.js';
import { confirmTimeframes } from '../../src/timeframes/timeframe.confirmation.js';

const manager = () => new TimeframeManager({ minimumCandles: { M5: 2, M15: 2 } });
const candles = (start, step, count) => Array.from({ length: count }, (_, i) => ({ id: `${start}-${i}`, timestamp: start + i * step, open: 1.1, high: 1.2, low: 1.0, close: 1.15 }));

test('manager excludes a forming candle and keeps chronological completed history', () => {
  const now = Date.UTC(2026, 0, 1, 0, 16);
  const result = manager().validateHistory({ symbol: 'eurusd', timeframe: 'M5', candles: candles(Date.UTC(2026,0,1,0,0), 300000, 4), now });
  assert.equal(result.valid, true);
  assert.equal(result.candles.length, 3);
  assert.equal(result.symbol, 'EURUSD');
});

test('manager fails closed when completed history is insufficient', () => {
  const result = manager().validateHistory({ symbol: 'EURUSD', timeframe: 'M15', candles: candles(Date.UTC(2026,0,1,0,0), 900000, 1), now: Date.UTC(2026,0,1,1,0) });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'INSUFFICIENT_COMPLETED_CANDLES');
});

test('M5 and M15 engines call only their configured analyser with valid history', async () => {
  const tm = manager();
  const now = Date.UTC(2026,0,1,1,0);
  let m5Called = false;
  let m15Called = false;
  const m5 = new M5Engine({ timeframeManager: tm, analyser: async input => { m5Called = input.timeframe === 'M5'; return { status: 'SIGNAL', direction: 'BULLISH' }; } });
  const m15 = new M15Engine({ timeframeManager: tm, analyser: async input => { m15Called = input.timeframe === 'M15'; return { status: 'SIGNAL', direction: 'BULLISH' }; } });
  const m5Result = await m5.analyze({ symbol: 'EURUSD', candles: candles(Date.UTC(2026,0,1,0,0), 300000, 3), now });
  const m15Result = await m15.analyze({ symbol: 'EURUSD', candles: candles(Date.UTC(2026,0,1,0,0), 900000, 3), now });
  assert.equal(m5Called, true);
  assert.equal(m15Called, true);
  assert.equal(m5Result.timeframe, 'M5');
  assert.equal(m15Result.timeframe, 'M15');
});

test('confirmation requires both timeframes to signal the same direction', () => {
  const confirmed = confirmTimeframes({ m5: { status: 'SIGNAL', direction: 'BULLISH' }, m15: { status: 'CANDIDATE', direction: 'BUY' } });
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.equal(confirmed.direction, 'LONG');
  const rejected = confirmTimeframes({ m5: { status: 'SIGNAL', direction: 'BULLISH' }, m15: { status: 'SIGNAL', direction: 'BEARISH' } });
  assert.equal(rejected.status, 'NO_CANDIDATE');
  assert.ok(rejected.reasons.includes('TIMEFRAME_DIRECTION_MISMATCH'));
});

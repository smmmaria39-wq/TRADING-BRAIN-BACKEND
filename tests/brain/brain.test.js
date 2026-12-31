// ===============================================
// File: tests/brain/brain.test.js
// Purpose: Verify decision orchestration, M5/M15 agreement, idempotency and canonical decision paths.
// ===============================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { DecisionCoordinator } from '../../src/brain/decision.coordinator.js';
import { DB_PATHS, paths } from '../../src/database/database.schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const validPair = () => ({
  symbol: 'EURUSD',
  m5Decision: { symbol: 'EURUSD', timeframe: 'M5', candleId: 'm5-1', status: 'CANDIDATE', direction: 'BUY', confidence: 0.7, strategyEvidence: [{ strategy: 'TEST' }] },
  m15Decision: { symbol: 'EURUSD', timeframe: 'M15', candleId: 'm15-1', status: 'CANDIDATE', direction: 'BUY', confidence: 0.8, strategyEvidence: [{ strategy: 'TEST' }] }
});

test('decision coordinator persists a candidate only when supplied M5 and M15 decisions agree', async () => {
  const saved = [];
  const coordinator = new DecisionCoordinator({ decisionsRepository: { saveDecision: async decision => saved.push(decision) } });
  const result = await coordinator.coordinate(validPair());
  assert.equal(result.status, 'CANDIDATE');
  assert.equal(result.timeframeAgreement, true);
  assert.equal(result.direction, 'BUY');
  assert.equal(saved.length, 1);
});

test('coordinator records disagreement as NO_CANDIDATE', async () => {
  const coordinator = new DecisionCoordinator();
  const input = validPair();
  input.m15Decision.direction = 'SELL';
  const result = await coordinator.coordinate(input);
  assert.equal(result.status, 'NO_CANDIDATE');
  assert.ok(result.rejectionReasons.includes('TIMEFRAME_DIRECTION_DISAGREEMENT'));
});

test('coordinator shares an in-flight decision instead of persisting duplicates', async () => {
  let saveCount = 0;
  let releaseSave;
  const saveGate = new Promise(resolve => { releaseSave = resolve; });
  const coordinator = new DecisionCoordinator({ decisionsRepository: { saveDecision: async () => { saveCount += 1; await saveGate; } } });
  const first = coordinator.coordinate(validPair());
  const second = coordinator.coordinate(validPair());
  releaseSave();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(saveCount, 1);
  assert.equal(a.decisionId, b.decisionId);
});

test('coordinator rejects mismatched symbols and timeframe labels', async () => {
  const coordinator = new DecisionCoordinator();
  const input = validPair();
  input.m15Decision.symbol = 'GBPUSD';
  await assert.rejects(coordinator.coordinate(input), /symbols do not match/);
  const invalid = validPair();
  invalid.m5Decision.timeframe = 'M15';
  await assert.rejects(coordinator.coordinate(invalid), /Invalid timeframe/);
});

test('decision paths use the documented decisions/{symbol} hierarchy', () => {
  assert.equal(paths.decisions('EURUSD'), 'decisions/EURUSD');
  assert.equal(paths.decision('EURUSD', 'decision-1'), 'decisions/EURUSD/decision-1');
  assert.equal(DB_PATHS.virtualAccount, 'account/virtual');
});

test('active-candidate reservation does not create an undocumented top-level database path', async () => {
  const source = await readFile(resolve(here, '../../src/database/decisions.repository.js'), 'utf8');
  assert.doesNotMatch(source, /active_candidates\//, 'Use an atomic reservation within decisions/{symbol}, not a new top-level path.');
});

test('historical replay exposes no future candles to the evaluator', async () => {
  const { PaperTradingEngine } = await import('../../src/simulation/paper-trading.engine.js');
  const engine = Object.create(PaperTradingEngine.prototype);
  const seen=[]; const candles=[1,2,3].map(timestamp=>({timestamp,open:1,high:2,low:0.5,close:1.5,complete:true}));
  engine.positions={list:async()=>[]}; engine.account={snapshot:()=>({equity:100})};
  const result=await engine.runHistoricalBacktest({candles,initialEquity:100,evaluate:({history})=>{seen.push(history.length);return {status:'NO_CANDIDATE'};}});
  assert.deepEqual(seen,[1,2,3]); assert.equal(result.mode,'PAPER'); assert.equal(result.report.metadata.candleCount,3);
});

test('historical replay rejects duplicate or out-of-order candles', async () => {
  const { PaperTradingEngine } = await import('../../src/simulation/paper-trading.engine.js');
  const engine=Object.create(PaperTradingEngine.prototype);engine.positions={list:async()=>[]};engine.account={snapshot:()=>({equity:100})};
  const c=t=>({timestamp:t,open:1,high:2,low:0.5,close:1.5});
  await assert.rejects(engine.runHistoricalBacktest({candles:[c(2),c(1)],initialEquity:100,evaluate:async()=>null}),/strictly chronological/);
});


test('historical replay rejects malformed OHLC geometry', async () => {
  const { PaperTradingEngine } = await import('../../src/simulation/paper-trading.engine.js');
  const engine=Object.create(PaperTradingEngine.prototype);engine.positions={list:async()=>[]};engine.account={snapshot:()=>({equity:100})};
  await assert.rejects(engine.runHistoricalBacktest({candles:[{timestamp:1,open:1,high:0.9,low:0.8,close:0.85}],initialEquity:100,evaluate:async()=>null}),/Invalid historical candle/);
});

test('schema mapping preserves canonical PAPER roots and declares broker-scoped paths', () => {
  assert.equal(DB_PATHS.virtualAccount, 'account/virtual');
  assert.equal(DB_PATHS.virtualPositions, 'positions/virtual');
  assert.equal(paths.connectorAccount('DEMO', 'acct-1'), 'account/broker/DEMO/acct-1');
  assert.equal(paths.brokerPositions('LIVE', 'acct-2'), 'positions/broker/LIVE/acct-2');
});

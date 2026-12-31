// ===============================================
// File: tests/simulation/simulation.test.js
// Purpose: Verify simulated fills, virtual position lifecycle, exits and PAPER ledger recovery.
// ===============================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulatedExecution } from '../../src/simulation/simulated-execution.js';
import { PositionManager } from '../../src/simulation/position.manager.js';
import { ExitEngine } from '../../src/simulation/exit.engine.js';
import { VirtualAccount } from '../../src/simulation/virtual-account.js';

const positionStore = () => {
  const rows = new Map();
  return { async savePosition(id, value) { rows.set(id, structuredClone(value)); }, async getPosition(id) { return structuredClone(rows.get(id) ?? null); }, async listPositions() { return [...rows.values()].map(value => structuredClone(value)); } };
};

test('simulated execution applies explicitly supplied spread and slippage assumptions', () => {
  const execution = new SimulatedExecution({ spreadModel: () => 0.0002, slippageModel: () => 0.0001 });
  const fill = execution.simulate({ side: 'BUY', referencePrice: 1.1, quote: {} });
  assert.equal(fill.mode, 'PAPER');
  assert.equal(fill.simulated, true);
  assert.ok(fill.assumedFillPrice > 1.1);
  assert.throws(() => new SimulatedExecution({}), /Explicit spreadModel and slippageModel/);
});

test('position manager persists open, marked and closed virtual positions', async () => {
  const repository = positionStore();
  const manager = new PositionManager({ repository, idFactory: () => 'paper-test-1' });
  const opened = await manager.open({ symbol: 'EURUSD', direction: 'LONG', size: 0.1, entryPrice: 1.1, stopLoss: 1.09 });
  assert.equal(opened.status, 'OPEN');
  await manager.updateMark(opened.positionId, 1.11, 10);
  const closed = await manager.close(opened.positionId, { exitPrice: 1.11, realizedPnl: 10, reason: 'TEST_EXIT' });
  assert.equal(closed.status, 'CLOSED');
  assert.equal(closed.mode, 'PAPER');
  assert.equal((await repository.getPosition(opened.positionId)).realizedPnl, 10);
});

test('exit engine returns configured exit reason only when a rule matches', () => {
  const engine = new ExitEngine({ exitRules: [(position, market) => market.price >= position.takeProfit ? { exit: true, reason: 'TARGET_REACHED' } : null] });
  const position = { status: 'OPEN', takeProfit: 1.12 };
  assert.equal(engine.evaluate(position, { price: 1.11 }).shouldExit, false);
  const result = engine.evaluate(position, { price: 1.12 });
  assert.equal(result.shouldExit, true);
  assert.equal(result.reason, 'TARGET_REACHED');
  assert.equal(result.mode, 'PAPER');
});

test('virtual account restores saved state and maintains realized and unrealized P&L', async () => {
  let saved = null;
  const repository = { async getVirtualAccount() { return saved; }, async saveVirtualAccount(account) { saved = structuredClone(account); } };
  const account = new VirtualAccount({ initialBalance: 500, repository });
  await account.initialize();
  await account.applyRealizedPnl(25);
  await account.setUnrealizedPnl(-5);
  assert.equal(account.snapshot().balance, 525);
  assert.equal(account.snapshot().equity, 520);
  const recovered = new VirtualAccount({ initialBalance: 500, repository });
  assert.equal((await recovered.initialize()).equity, 520);
});


test('position manager supports multiple independently persisted virtual positions', async () => {
  const repository = positionStore();
  let next = 0;
  const manager = new PositionManager({ repository, idFactory: () => `paper-multi-${++next}` });
  const first = await manager.open({ symbol: 'EURUSD', direction: 'LONG', size: 0.01, entryPrice: 1.1, stopLoss: 1.09 });
  const second = await manager.open({ symbol: 'GBPUSD', direction: 'SHORT', size: 0.01, entryPrice: 1.27, stopLoss: 1.28 });
  const positions = await manager.list();
  assert.equal(positions.length, 2);
  assert.deepEqual(new Set(positions.map(p => p.positionId)), new Set([first.positionId, second.positionId]));
  assert.ok(positions.every(p => p.mode === 'PAPER' && p.status === 'OPEN'));
});

test('simulation results calculate drawdown from a chronological equity curve', async () => {
  const { SimulationResults } = await import('../../src/simulation/simulation.results.js');
  const result=new SimulationResults().summarizeEquityCurve([{timestamp:1,equity:100},{timestamp:2,equity:90},{timestamp:3,equity:110}]);
  assert.equal(result.maxDrawdown,10); assert.equal(result.maxDrawdownFraction,0.1); assert.equal(result.endingEquity,110);
});

test('PAPER account validator refuses broker snapshots and virtual account stays virtual', async () => {
  const { validateAccount } = await import('../../src/account/account.validator.js');
  const now = new Date().toISOString();
  const virtual = {accountId:'virtual',virtual:true,mode:'PAPER',currency:'USD',initialBalance:100,balance:100,equity:100,realizedPnl:0,unrealizedPnl:0,createdAt:now,updatedAt:now};
  assert.equal(validateAccount(virtual,{mode:'PAPER'}).valid,true);
  assert.equal(validateAccount({...virtual,mode:'DEMO',accountId:'broker-1',virtual:false,broker:'MT5',accountType:'DEMO'},{mode:'PAPER'}).valid,false);
});

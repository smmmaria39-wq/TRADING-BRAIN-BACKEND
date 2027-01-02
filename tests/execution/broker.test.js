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
  account: { equity: 10000, margin: 0, freeMargin: 10000, positions: [], pendingOrders: [] }, metadata: { EURUSD: meta }, ...extra
});

test('sizes to 0.5% risk', () => {
  const result = evaluateRisk(input());
  assert.equal(result.volume, 0.5);
  assert.ok(result.riskAmount <= 50.000001);
});

test('blocks on daily loss, unprotected position and duplicate symbol', () => {
  const account = { equity: 9790, margin: 0, freeMargin: 9790, positions: [], pendingOrders: [] };
  assert.deepEqual(evaluateRisk(input({ account })).reasons, ['DAILY_LOSS_LIMIT']);
  const unprotected = { ...input().account, positions: [{ symbol: 'EURUSD', type: 0, priceOpen: 1.1, stopLoss: 0, volume: 1 }] };
  assert.deepEqual(evaluateRisk(input({ account: unprotected })).reasons, ['POSITION_WITHOUT_STOP_LOSS']);
  assert.deepEqual(evaluateRisk(input({ reserved: [{ symbol: 'EURUSD', riskAmount: 10, marginUsed: 1 }] })).reasons, ['SYMBOL_ALREADY_HAS_A_TRADE']);
});

test('rejects wrong-side stops and unsupported position types instead of understating exposure', () => {
  const wrongBuyStop = { ...input().account, positions: [{ symbol: 'EURUSD', type: 0, priceOpen: 1.1, stopLoss: 1.101, volume: 0.1 }] };
  assert.deepEqual(evaluateRisk(input({ account: wrongBuyStop })).reasons, ['POSITION_STOP_LOSS_DIRECTION_INVALID']);
  const wrongSellStop = { ...input().account, positions: [{ symbol: 'EURUSD', type: 1, priceOpen: 1.1, stopLoss: 1.099, volume: 0.1 }] };
  assert.deepEqual(evaluateRisk(input({ account: wrongSellStop })).reasons, ['POSITION_STOP_LOSS_DIRECTION_INVALID']);
  const invalidType = { ...input().account, positions: [{ symbol: 'EURUSD', type: 2, priceOpen: 1.1, stopLoss: 1.09, volume: 0.1 }] };
  assert.deepEqual(evaluateRisk(input({ account: invalidType })).reasons, ['POSITION_TYPE_INVALID']);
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
  const database = { async get(path) { return data[path] ?? null; }, async set(path, value) { data[path] = value; return value; }, async transaction(path, update) { const next = update(data[path] ?? null); if (next !== undefined) data[path] = next; return { committed: next !== undefined, value: data[path] ?? null }; } };
  const service = new BrokerTradingService({ mode: 'DEMO', policy: loadBrokerPolicy('DEMO', {}), database, clock: () => clock });
  const command = status => ({ accountId: 'a', connectorId: 'c', mode: 'DEMO', symbol: 'EURUSD', status, claimedAt: new Date(clock).toISOString() });
  data['broker_commands/c'] = { one: command('CLAIMED'), two: command('CLAIMED') };
  clock += 61_000;
  await service.onAccountSnapshot('c', { accountId: 'a', equity: 1 });
  assert.equal(data['commands/c'].one.status, 'UNKNOWN');
  await service.onAccountSnapshot('c', { accountId: 'a', equity: 1, recentDeals: [{ comment: 'TB-one' }] });
  assert.equal(data['commands/c'].one.status, 'FILLED');
  clock += 10 * 60_000;
  await service.onAccountSnapshot('c', { accountId: 'a', equity: 1 });
  assert.equal(data['commands/c'].two.status, 'REJECTED');
});


test('broker command round-trip uses canonical commands path and reconciliation reads the same record', async () => {
  const data = {};
  const readPath = path => path.split('/').reduce((value, key) => value == null ? null : value[key] ?? null, data);
  const writePath = (path, value) => {
    const keys = path.split('/'); let node = data;
    for (const key of keys.slice(0, -1)) node = node[key] ||= {};
    node[keys.at(-1)] = value;
  };
  const database = {
    async get(path) { return readPath(path); },
    async set(path, value) { writePath(path, value); return value; },
    async transaction(path, update) {
      const current = readPath(path);
      const next = update(current);
      if (next !== undefined) writePath(path, next);
      return { committed: next !== undefined, value: readPath(path) };
    }
  };
  const now = Date.now();
  writePath('account/broker/DEMO/a', {
    connectorId: 'c', accountId: 'a', accountType: 'DEMO', mode: 'DEMO', verified: true,
    equity: 10000, balance: 10000, margin: 0, freeMargin: 10000,
    positions: [], pendingOrders: [], recentDeals: [], receivedAt: new Date(now).toISOString()
  });
  const commandId = 'abcdef0123456789abcdef01';
  writePath('commands/c', { [commandId]: {
    commandId, connectorId: 'c', accountId: 'a', mode: 'DEMO', simulationOnly: false,
    symbol: 'EURUSD', direction: 'BUY', volume: 0.1, status: 'PENDING',
    createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 60000).toISOString(),
    riskAmount: 25, marginUsed: 200
  } });
  const service = new BrokerTradingService({
    mode: 'DEMO', policy: loadBrokerPolicy('DEMO', {}), database,
    getConnector: async () => ({ connectorId: 'c', accountId: 'a' }),
    getSettings: async () => ({ enabled: true, paused: false, emergencyStop: false }),
    executionEnabled: () => true, clock: () => now
  });
  const claimed = await service.claimCommand({ connectorId: 'c', accountId: 'a', mode: 'DEMO' });
  assert.equal(claimed.commandId, commandId);
  const ack = await service.recordCommandAcknowledgement({
    connectorId: 'c', commandId, accountId: 'a', mode: 'DEMO',
    acknowledgement: { preflightAccepted: true, reason: 'PREFLIGHT_OK' }
  });
  assert.equal(ack.status, 'ACKNOWLEDGED');
  const result = await service.recordExecutionResult({
    connectorId: 'c', commandId, accountId: 'a', mode: 'DEMO', resultStatus: 'FILLED',
    brokerResult: { retcode: 10009, message: 'done', order: '123', deal: '456', price: 1.1, volume: 0.1 }
  });
  assert.equal(result.status, 'FILLED');
  assert.equal(readPath(`commands/c/${commandId}`).status, 'FILLED');

  const partialCommandId = '1234567890abcdef12345678';
  writePath(`commands/c/${partialCommandId}`, {
    commandId: partialCommandId, connectorId: 'c', accountId: 'a', mode: 'DEMO', simulationOnly: false,
    symbol: 'GBPUSD', direction: 'BUY', volume: 0.1, status: 'PENDING',
    createdAt: new Date(now + 1).toISOString(), expiresAt: new Date(now + 60000).toISOString()
  });
  const partialClaim = await service.claimCommand({ connectorId: 'c', accountId: 'a', mode: 'DEMO' });
  assert.equal(partialClaim.commandId, partialCommandId);
  await service.recordCommandAcknowledgement({ connectorId: 'c', commandId: partialCommandId, accountId: 'a', mode: 'DEMO', acknowledgement: { preflightAccepted: true } });
  const partialResult = await service.recordExecutionResult({
    connectorId: 'c', commandId: partialCommandId, accountId: 'a', mode: 'DEMO', resultStatus: 'FILLED',
    brokerResult: { retcode: 10010, message: 'partially filled', order: '789', deal: '987', price: 1.2, volume: 0.05 }
  });
  assert.equal(partialResult.status, 'PARTIAL');

  // The reconciliation selector is the same pure helper used by ConnectorService.
  const { selectBrokerReconciliationCommands } = await import('../../src/database/database.schema.js');
  const reconciliationCommands = selectBrokerReconciliationCommands(readPath('commands/c'), { mode: 'DEMO', accountId: 'a' });
  assert.equal(reconciliationCommands.length, 2);
  assert.equal(reconciliationCommands.find(item => item.commandId === commandId).status, 'FILLED');
  assert.equal(reconciliationCommands.find(item => item.commandId === partialCommandId).status, 'PARTIAL');
  writePath('reconciliation/DEMO/a', { commandCount: reconciliationCommands.length, commands: reconciliationCommands });
  assert.equal(readPath('reconciliation/DEMO/a').commandCount, 2);
});

test('tiered limits follow account size, including cent accounts', () => {
  const policy = loadBrokerPolicy('LIVE', { LIVE_RISK_PROFILE: 'TIERED' });
  const positions = (equity, currency = 'USD') => policy.limitsFor({ equity, currency }).maxOpenPositions;
  assert.deepEqual([positions(10), positions(49.99), positions(50), positions(1000)], [1, 1, 2, 3]);
  assert.equal(positions(1000, 'USC'), 1);
  assert.equal(positions(6000, 'USC'), 2);
});

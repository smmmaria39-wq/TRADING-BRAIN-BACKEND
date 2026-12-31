import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketAnalysisService } from '../../src/services/market-analysis.service.js';

function makeCandles(stepMs, count, now = Date.now()) {
  return Array.from({ length: count }, (_, index) => {
    const openTime = now - (count - index) * stepMs;
    const base = 1.08 + index * 0.00001 + Math.sin(index / 7) * 0.00008;
    return {
      candleId: String(openTime),
      openTime: new Date(openTime).toISOString(),
      closeTime: new Date(openTime + stepMs).toISOString(),
      timestamp: openTime,
      open: base,
      high: base + 0.0002,
      low: base - 0.0002,
      close: base + 0.00003,
      tickVolume: 100,
      completed: true
    };
  });
}

test('market analysis persists M5/M15 snapshots and explicitly records ANALYSIS_ONLY (not a strategy candidate)', async () => {
  const writes = { analysis: [], decisions: [] };
  const marketDataRepository = {
    async getCandles(_symbol, timeframe) {
      return timeframe === 'M5'
        ? makeCandles(5 * 60 * 1000, 300)
        : makeCandles(15 * 60 * 1000, 300);
    }
  };
  const analysisRepository = {
    async saveAnalysis(...args) { writes.analysis.push(args); }
  };
  const decisionsRepository = {
    async saveDecision(record) { writes.decisions.push(record); }
  };

  const service = new MarketAnalysisService({
    marketDataRepository,
    analysisRepository,
    decisionsRepository
  });

  const result = await service.processSymbol('EURUSD');

  assert.equal(result.status, 'COMPLETED');
  assert.equal(writes.analysis.length, 2);
  assert.equal(writes.decisions.length, 1);
  assert.equal(writes.decisions[0].status, 'NO_CANDIDATE');
  assert.equal(writes.decisions[0].outcome, 'ANALYSIS_ONLY');
  assert.equal(result.analysis.M5.status, 'READY');
  assert.equal(result.analysis.M15.status, 'READY');
});

test('market analysis waits safely when either timeframe has insufficient history', async () => {
  const service = new MarketAnalysisService({
    marketDataRepository: {
      async getCandles(_symbol, timeframe) {
        return makeCandles(timeframe === 'M5' ? 300000 : 900000, 20);
      }
    },
    analysisRepository: { async saveAnalysis() {} },
    decisionsRepository: { async saveDecision() {} }
  });

  const result = await service.processSymbol('GBPUSD');
  assert.equal(result.status, 'INSUFFICIENT_HISTORY');
});

test('market analysis test contract keeps PAPER virtual records isolated from broker paths', async () => {
  const { DB_PATHS, paths } = await import('../../src/database/database.schema.js');
  assert.equal(DB_PATHS.virtualAccount, 'account/virtual');
  assert.notEqual(DB_PATHS.virtualAccount, paths.connectorAccount('DEMO', 'account-7'));
  assert.match(paths.brokerOrders('DEMO', 'account-7'), /^orders\/broker\/DEMO\/account-7$/);
});

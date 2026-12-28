// ===============================================
// File: src/database/market-data.repository.js
// Purpose: Persist and query normalized market candles and quote metadata.
// ===============================================
import { databaseService } from './database.service.js';
import { paths } from './database.schema.js';
export const marketDataRepository = Object.freeze({
  saveCandle(symbol, timeframe, candleId, candle) { return databaseService.set(paths.candles(symbol, timeframe, candleId), { ...candle, symbol, timeframe, candleId, storedAt: new Date().toISOString() }); },
  async saveCandles(symbol, timeframe, candles) { const updates = {}; for (const item of candles) updates[item.candleId] = { ...item, symbol, timeframe, storedAt: new Date().toISOString() }; await databaseService.update(paths.candleSeries(symbol, timeframe), updates); return candles.length; },
  getCandle(symbol, timeframe, candleId) { return databaseService.get(paths.candles(symbol, timeframe, candleId)); },
  async getCandles(symbol, timeframe, limit = 500) { if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('Candle limit must be between 1 and 5000.'); const value = await databaseService.get(paths.candleSeries(symbol, timeframe)); return Object.values(value || {}).sort((a,b) => Number(a.timestamp) - Number(b.timestamp)).slice(-limit); },
  async getLatestCandle(symbol, timeframe) { const rows = await this.getCandles(symbol, timeframe, 1); return rows.at(-1) || null; }
});

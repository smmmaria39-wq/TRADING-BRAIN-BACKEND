// ===============================================
// File: src/database/analysis.repository.js
// Purpose: Persist and retrieve descriptive market analysis snapshots.
// ===============================================

import { databaseService } from './database.service.js';
import { paths } from './database.schema.js';

export const analysisRepository = Object.freeze({
  async saveAnalysis(symbol, timeframe, candleId, analysis) {
    if (!symbol || !timeframe || !candleId || !analysis || typeof analysis !== 'object') {
      throw new TypeError('Symbol, timeframe, candle ID and analysis are required.');
    }

    const record = {
      ...analysis,
      symbol: String(symbol).toUpperCase(),
      timeframe: String(timeframe).toUpperCase(),
      candleId: String(candleId),
      mode: String(analysis.mode || 'PAPER').toUpperCase(),
      sourceTimestamp: analysis.sourceTimestamp || analysis.closeTime || analysis.timestamp || null,
      evaluatedAt: analysis.evaluatedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await databaseService.set(
      paths.analysis(record.symbol, record.timeframe, record.candleId),
      record
    );

    return record;
  },

  getAnalysis(symbol, timeframe, candleId) {
    return databaseService.get(
      paths.analysis(symbol, timeframe, candleId)
    );
  },

  async listAnalysis(symbol, timeframe, limit = 100) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
      throw new RangeError('Analysis limit must be between 1 and 5000.');
    }

    const normalizedSymbol = String(symbol).toUpperCase();
    const normalizedTimeframe = String(timeframe).toUpperCase();
    const value = await databaseService.get(
      `analysis/${normalizedSymbol}/${normalizedTimeframe}`
    );

    return Object.values(value || {})
      .filter(item => item && typeof item === 'object')
      .sort((a, b) => Date.parse(a.evaluatedAt || a.updatedAt || 0) - Date.parse(b.evaluatedAt || b.updatedAt || 0))
      .slice(-limit);
  },

  async getLatestAnalysis(symbol, timeframe) {
    const rows = await this.listAnalysis(symbol, timeframe, 1);
    return rows.at(-1) || null;
  }
});

export default analysisRepository;

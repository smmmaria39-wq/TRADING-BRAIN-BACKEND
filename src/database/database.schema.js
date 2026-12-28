// ===============================================
// File: src/database/database.schema.js
// Purpose: Define canonical Firebase Realtime Database paths and path validation.
// ===============================================
const segment = value => { const s = String(value ?? '').trim(); if (!s || /[.#$\[\]/]/.test(s)) throw new Error('Invalid Firebase path segment.'); return s; };
export const DB_PATHS = Object.freeze({ systemStatus: 'system/status', brainSettings: 'settings/brain', controls: 'controls', virtualAccount: 'account/virtual', performanceSummary: 'performance/summary' });
export const paths = Object.freeze({
  connector: id => `connector/${segment(id)}`,
  candles: (symbol, timeframe, candleId) => `market_data/${segment(symbol)}/${segment(timeframe)}/${segment(candleId)}`,
  candleSeries: (symbol, timeframe) => `market_data/${segment(symbol)}/${segment(timeframe)}`,
  analysis: (symbol, timeframe, candleId) => `analysis/${segment(symbol)}/${segment(timeframe)}/${segment(candleId)}`,
  decisions: symbol => `decisions/${segment(symbol)}`,
  decision: (symbol, id) => `decisions/${segment(symbol)}/${segment(id)}`,
  commands: id => `commands/${segment(id)}`,
  virtualPosition: id => `positions/virtual/${segment(id)}`,
  virtualPositions: 'positions/virtual',
  analytics: (period, key) => `analytics/${segment(period)}/${segment(key)}`,
  logs: (date, id) => `logs/${segment(date)}/${segment(id)}`,
  notification: id => `notifications/${segment(id)}`
});

// ===============================================
// File: src/indicators/macd.js
// Purpose: Calculate MACD line, signal line and histogram using explicit periods.
// ===============================================

import { emaSeries } from './ema.js';
function validatePeriods(fastPeriod, slowPeriod, signalPeriod) {
  for (const [name, value] of Object.entries({ fastPeriod, slowPeriod, signalPeriod })) if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive configured integer.`);
  if (fastPeriod >= slowPeriod) throw new RangeError('MACD fastPeriod must be less than slowPeriod.');
}
export function calculateMACD(values, fastPeriod, slowPeriod, signalPeriod) {
  validatePeriods(fastPeriod, slowPeriod, signalPeriod);
  if (!Array.isArray(values) || values.some(v => !Number.isFinite(Number(v)))) throw new TypeError('MACD values must be finite numbers.');
  const data = values.map(Number);
  const fast = emaSeries(data, fastPeriod); const slow = emaSeries(data, slowPeriod);
  const line = data.map((_, i) => fast[i] == null || slow[i] == null ? null : fast[i] - slow[i]);
  const firstValid = line.findIndex(v => v !== null);
  if (firstValid < 0) return { macd: null, signal: null, histogram: null, series: [] };
  const compactSignal = emaSeries(line.slice(firstValid), signalPeriod);
  const signal = Array(firstValid).fill(null).concat(compactSignal);
  const series = line.map((value, i) => ({ macd: value, signal: signal[i] ?? null, histogram: value == null || signal[i] == null ? null : value - signal[i] }));
  const last = series.at(-1) || {};
  return { macd: last.macd ?? null, signal: last.signal ?? null, histogram: last.histogram ?? null, series };
}
export default calculateMACD;

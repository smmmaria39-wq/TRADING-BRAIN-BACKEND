// ===============================================
// File: src/indicators/ema.js
// Purpose: Calculate Exponential Moving Average using an explicitly configured period.
// ===============================================

const finiteSeries = (values) => {
  if (!Array.isArray(values) || values.some((v) => !Number.isFinite(Number(v)))) {
    throw new TypeError('EMA values must be an array of finite numbers.');
  }
  return values.map(Number);
};
const validPeriod = (period) => {
  if (!Number.isInteger(period) || period < 1) throw new RangeError('EMA period must be a positive integer supplied by configuration.');
};
export function calculateEMA(values, period) {
  validPeriod(period);
  const data = finiteSeries(values);
  if (data.length < period) return null;
  const seed = data.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  const multiplier = 2 / (period + 1);
  let ema = seed;
  for (let i = period; i < data.length; i += 1) ema = (data[i] - ema) * multiplier + ema;
  return ema;
}
export function emaSeries(values, period) {
  validPeriod(period);
  const data = finiteSeries(values);
  if (data.length < period) return [];
  const multiplier = 2 / (period + 1);
  let ema = data.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  const result = Array(period - 1).fill(null);
  result.push(ema);
  for (let i = period; i < data.length; i += 1) { ema = (data[i] - ema) * multiplier + ema; result.push(ema); }
  return result;
}
export default calculateEMA;

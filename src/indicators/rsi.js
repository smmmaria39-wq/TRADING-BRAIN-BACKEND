// ===============================================
// File: src/indicators/rsi.js
// Purpose: Calculate Wilder RSI with caller-supplied period and smoothing configuration.
// ===============================================

const validate = (values, period, smoothing) => {
  if (!Array.isArray(values) || values.some(v => !Number.isFinite(Number(v)))) throw new TypeError('RSI values must be finite numbers.');
  if (!Number.isInteger(period) || period < 1) throw new RangeError('RSI period must be supplied as a positive integer.');
  if (smoothing !== 'WILDER') throw new Error('RSI smoothing must explicitly be WILDER; unsupported smoothing is rejected.');
};
export function calculateRSI(values, period, smoothing) {
  validate(values, period, smoothing);
  const data = values.map(Number);
  if (data.length <= period) return null;
  let gain = 0; let loss = 0;
  for (let i = 1; i <= period; i += 1) { const change = data[i] - data[i - 1]; gain += Math.max(change, 0); loss += Math.max(-change, 0); }
  let averageGain = gain / period; let averageLoss = loss / period;
  for (let i = period + 1; i < data.length; i += 1) { const change = data[i] - data[i - 1]; averageGain = ((averageGain * (period - 1)) + Math.max(change, 0)) / period; averageLoss = ((averageLoss * (period - 1)) + Math.max(-change, 0)) / period; }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  if (averageGain === 0) return 0;
  const rs = averageGain / averageLoss;
  return 100 - (100 / (1 + rs));
}
export default calculateRSI;

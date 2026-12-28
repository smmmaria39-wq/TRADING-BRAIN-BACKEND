// ===============================================
// File: src/indicators/atr.js
// Purpose: Calculate Wilder Average True Range with an explicit period.
// ===============================================

function validate(candles, period) {
  if (!Array.isArray(candles) || candles.some(c => !c || ![c.high,c.low,c.close].every(v => Number.isFinite(Number(v))))) throw new TypeError('ATR requires candles with finite high, low and close values.');
  if (!Number.isInteger(period) || period < 1) throw new RangeError('ATR period must be a positive configured integer.');
  for (const c of candles) if (Number(c.high) < Number(c.low)) throw new RangeError('Candle high cannot be below low.');
}
export function calculateATR(candles, period) {
  validate(candles, period);
  if (candles.length <= period) return null;
  const tr = candles.slice(1).map((c, i) => Math.max(Number(c.high)-Number(c.low), Math.abs(Number(c.high)-Number(candles[i].close)), Math.abs(Number(c.low)-Number(candles[i].close))));
  if (tr.length < period) return null;
  let atr = tr.slice(0, period).reduce((a,b)=>a+b,0)/period;
  for (let i=period;i<tr.length;i+=1) atr=((atr*(period-1))+tr[i])/period;
  return atr;
}
export default calculateATR;

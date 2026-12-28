// ===============================================
// File: src/indicators/bollinger-bands.js
// Purpose: Calculate Bollinger middle, upper and lower bands using explicit period and deviation multiplier.
// ===============================================

export function calculateBollingerBands(values, period, deviationMultiplier) {
  if (!Array.isArray(values) || values.some(v=>!Number.isFinite(Number(v)))) throw new TypeError('Bollinger values must be finite numbers.');
  if (!Number.isInteger(period)||period<1) throw new RangeError('Bollinger period must be a positive configured integer.');
  if (!Number.isFinite(deviationMultiplier)||deviationMultiplier<=0) throw new RangeError('Bollinger deviationMultiplier must be explicitly configured and positive.');
  const data=values.map(Number);if(data.length<period)return null;const window=data.slice(-period);const middle=window.reduce((a,b)=>a+b,0)/period;const variance=window.reduce((sum,v)=>sum+((v-middle)**2),0)/period;const standardDeviation=Math.sqrt(variance);return {middle,upper:middle+deviationMultiplier*standardDeviation,lower:middle-deviationMultiplier*standardDeviation,standardDeviation};
}
export default calculateBollingerBands;

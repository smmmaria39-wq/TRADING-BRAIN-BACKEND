// ===============================================
// File: src/analysis/price-action/breakout.analyser.js
// Purpose: Evaluate whether the latest completed candle closes beyond a supplied zone.
// ===============================================
export function analyseBreakout(candles,zones,{minimumCloseDistance=0}={}) {
 if(!Array.isArray(candles)||!candles.length||!Array.isArray(zones))throw new TypeError('Candles and zones are required.');const c=candles.at(-1),close=Number(c.close),min=Number(minimumCloseDistance);if(!Number.isFinite(close)||!Number.isFinite(min)||min<0)throw new Error('Invalid close or breakout distance.');
 const zone=zones.find(z=>z.type==='RESISTANCE'&&close>Number(z.upper)+min)||zones.find(z=>z.type==='SUPPORT'&&close<Number(z.lower)-min);if(!zone)return {status:'NO_BREAKOUT',direction:'NEUTRAL',zone:null,candleTime:c.time??null};return {status:'BREAKOUT_CONFIRMED',direction:zone.type==='RESISTANCE'?'BULLISH':'BEARISH',zone:{type:zone.type,lower:zone.lower,upper:zone.upper},close,candleTime:c.time??null};
}
export default analyseBreakout;

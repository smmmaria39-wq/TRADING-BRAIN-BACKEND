// ===============================================
// File: src/analysis/market/volatility.analyser.js
// Purpose: Calculate true-range volatility and apply configured simulation restrictions.
// ===============================================
export function analyseVolatility(candles,{period,maximumAllowed}={}) {
 if(!Array.isArray(candles)||!Number.isInteger(period)||period<1||candles.length<period+1)throw new Error('Sufficient candles and a positive volatility period are required.');const tr=[];for(let i=1;i<candles.length;i++){const c=candles[i],p=candles[i-1],h=Number(c.high),l=Number(c.low),pc=Number(p.close);if(![h,l,pc].every(Number.isFinite)||h<l)throw new TypeError('Invalid OHLC input.');tr.push(Math.max(h-l,Math.abs(h-pc),Math.abs(l-pc)));}const values=tr.slice(-period),atr=values.reduce((a,b)=>a+b,0)/period;const cap=maximumAllowed===undefined?null:Number(maximumAllowed);if(cap!==null&&(!Number.isFinite(cap)||cap<0))throw new Error('maximumAllowed must be a non-negative number.');return {method:'SMA_TRUE_RANGE',period,value:atr,restricted:cap!==null&&atr>cap,maximumAllowed:cap};
}
export default analyseVolatility;

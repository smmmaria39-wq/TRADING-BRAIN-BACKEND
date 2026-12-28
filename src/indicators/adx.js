// ===============================================
// File: src/indicators/adx.js
// Purpose: Calculate ADX and positive/negative directional movement using an explicit period.
// ===============================================

export function calculateADX(candles, period) {
  if (!Array.isArray(candles) || candles.some(c => !c || ![c.high,c.low,c.close].every(v=>Number.isFinite(Number(v))))) throw new TypeError('ADX requires finite OHLC candle data.');
  if (!Number.isInteger(period) || period < 1) throw new RangeError('ADX period must be a positive configured integer.');
  if (candles.length < (period * 2) + 1) return null;
  const tr=[], plusDM=[], minusDM=[];
  for(let i=1;i<candles.length;i+=1){const p=candles[i-1],c=candles[i];const up=Number(c.high)-Number(p.high),down=Number(p.low)-Number(c.low);plusDM.push(up>down&&up>0?up:0);minusDM.push(down>up&&down>0?down:0);tr.push(Math.max(Number(c.high)-Number(c.low),Math.abs(Number(c.high)-Number(p.close)),Math.abs(Number(c.low)-Number(p.close))));}
  const smooth=(arr)=>{let v=arr.slice(0,period).reduce((a,b)=>a+b,0);const out=[v];for(let i=period;i<arr.length;i+=1){v=v-(v/period)+arr[i];out.push(v);}return out;};
  const trs=smooth(tr), p=smooth(plusDM), m=smooth(minusDM), dx=[];
  for(let i=0;i<trs.length;i+=1){if(!trs[i]){dx.push(0);continue;}const pdi=100*p[i]/trs[i],mdi=100*m[i]/trs[i],sum=pdi+mdi;dx.push(sum===0?0:100*Math.abs(pdi-mdi)/sum);}
  if(dx.length<period)return null;let adx=dx.slice(0,period).reduce((a,b)=>a+b,0)/period;for(let i=period;i<dx.length;i+=1)adx=((adx*(period-1))+dx[i])/period;
  const last=trs.length-1;return {adx,plusDI:trs[last]?100*p[last]/trs[last]:0,minusDI:trs[last]?100*m[last]/trs[last]:0};
}
export default calculateADX;

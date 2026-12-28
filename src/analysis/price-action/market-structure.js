// ===============================================
// File: src/analysis/price-action/market-structure.js
// Purpose: Derive swing points and structural direction from OHLC history.
// ===============================================
const valid=c=>c&&['high','low','open','close'].every(k=>Number.isFinite(Number(c[k])))&&Number(c.high)>=Number(c.low);
export function analyseMarketStructure(candles,{swingLeft,swingRight}={}) {
  if(!Array.isArray(candles)||candles.length<3||!candles.every(valid)) throw new TypeError('At least three valid OHLC candles are required.');
  if(!Number.isInteger(swingLeft)||!Number.isInteger(swingRight)||swingLeft<1||swingRight<1) throw new Error('swingLeft and swingRight must be configured as positive integers.');
  const highs=[],lows=[];
  for(let i=swingLeft;i<candles.length-swingRight;i++){const h=Number(candles[i].high),l=Number(candles[i].low);if(candles.slice(i-swingLeft,i+swingRight+1).every((x,j)=>j===swingLeft||h>Number(x.high)))highs.push({index:i,price:h,time:candles[i].time??null});if(candles.slice(i-swingLeft,i+swingRight+1).every((x,j)=>j===swingLeft||l<Number(x.low)))lows.push({index:i,price:l,time:candles[i].time??null});}
  const last=(a)=>a.slice(-2); const hh=last(highs),ll=last(lows);let direction='UNCLEAR';if(hh.length===2&&ll.length===2){if(hh[1].price>hh[0].price&&ll[1].price>ll[0].price)direction='UPTREND';else if(hh[1].price<hh[0].price&&ll[1].price<ll[0].price)direction='DOWNTREND';else direction='RANGE_OR_TRANSITION';}
  return {direction,swingHighs:highs,swingLows:lows,latestCandleTime:candles.at(-1).time??null};
}
export default analyseMarketStructure;

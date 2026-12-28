// ===============================================
// File: src/analysis/price-action/bos-choch.js
// Purpose: Detect close-confirmed break-of-structure and change-of-character events.
// ===============================================
export function detectStructureEvents(candles,structure,{minimumBreakDistance=0}={}) {
 if(!Array.isArray(candles)||!candles.length||!structure)throw new TypeError('Candles and market structure are required.');
 const c=candles.at(-1),close=Number(c.close),highs=structure.swingHighs??[],lows=structure.swingLows??[];if(!Number.isFinite(close))throw new TypeError('Latest close is invalid.');
 const h=highs.at(-1),l=lows.at(-1),distance=Number(minimumBreakDistance);if(!Number.isFinite(distance)||distance<0)throw new Error('minimumBreakDistance must be non-negative.');
 let event='NONE',direction='NEUTRAL',level=null;if(h&&close>Number(h.price)+distance){direction='BULLISH';level=h.price;event=structure.direction==='DOWNTREND'?'CHOCH':'BOS';}else if(l&&close<Number(l.price)-distance){direction='BEARISH';level=l.price;event=structure.direction==='UPTREND'?'CHOCH':'BOS';}
 return {event,direction,brokenLevel:level,candleTime:c.time??null,confirmedByClose:event!=='NONE'};
}
export default detectStructureEvents;

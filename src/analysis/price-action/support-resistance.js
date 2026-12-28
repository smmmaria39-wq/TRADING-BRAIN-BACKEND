// ===============================================
// File: src/analysis/price-action/support-resistance.js
// Purpose: Cluster swing levels into configurable support/resistance zones.
// ===============================================
export function findSupportResistance(candles,{swingLeft,swingRight,tolerance}={}) {
 if(!Array.isArray(candles)||!candles.length||!Number.isFinite(Number(tolerance))||Number(tolerance)<=0)throw new Error('Candles and a positive price tolerance are required.');
 if(!Number.isInteger(swingLeft)||!Number.isInteger(swingRight)||swingLeft<1||swingRight<1)throw new Error('Swing window configuration is required.');
 const levels=[];for(let i=swingLeft;i<candles.length-swingRight;i++){const c=candles[i];if(!c||!Number.isFinite(Number(c.high))||!Number.isFinite(Number(c.low)))throw new TypeError('Invalid candle.');const w=candles.slice(i-swingLeft,i+swingRight+1);if(w.every((x,j)=>j===swingLeft||Number(c.high)>Number(x.high)))levels.push({price:Number(c.high),type:'RESISTANCE',index:i});if(w.every((x,j)=>j===swingLeft||Number(c.low)<Number(x.low)))levels.push({price:Number(c.low),type:'SUPPORT',index:i});}
 const zones=[];for(const level of levels){let zone=zones.find(z=>z.type===level.type&&Math.abs(z.center-level.price)<=Number(tolerance));if(!zone){zone={type:level.type,center:level.price,levels:[],touches:0};zones.push(zone);}zone.levels.push(level);zone.touches++;zone.center=zone.levels.reduce((s,x)=>s+x.price,0)/zone.levels.length;}
 return zones.map(z=>({...z,lower:Math.min(...z.levels.map(x=>x.price)),upper:Math.max(...z.levels.map(x=>x.price))}));
}
export default findSupportResistance;

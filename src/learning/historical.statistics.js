// ===============================================
// File: src/learning/historical.statistics.js
// Purpose: Build descriptive historical summaries from stored candles and PAPER simulation outcomes.
// ===============================================

export function buildHistoricalStatistics({candles=[],trades=[]}={}){if(!Array.isArray(candles)||!Array.isArray(trades))throw new TypeError('Historical inputs must be arrays.');const validCandles=candles.filter(c=>c&&[c.open,c.high,c.low,c.close].every(v=>Number.isFinite(Number(v)))&&Number(c.high)>=Number(c.low));const timestamps=validCandles.map(c=>Date.parse(c.timestamp)).filter(Number.isFinite).sort((a,b)=>a-b);const outcomes=trades.filter(t=>t&&Number.isFinite(Number(t.realizedPnl))&&['CLOSED','COMPLETED'].includes(t.status));const pnl=outcomes.map(t=>Number(t.realizedPnl));return {mode:'PAPER',candleCount:validCandles.length,firstCandleAt:timestamps.length?new Date(timestamps[0]).toISOString():null,lastCandleAt:timestamps.length?new Date(timestamps.at(-1)).toISOString():null,completedTradeCount:outcomes.length,netRealizedPnl:pnl.reduce((a,b)=>a+b,0),bySymbol:groupSum(outcomes,'symbol'),byStrategy:groupSum(outcomes,'strategyId'),calculatedAt:new Date().toISOString()};}
function groupSum(rows,key){return rows.reduce((out,row)=>{const label=String(row[key]??'UNSPECIFIED');const amount=Number(row.realizedPnl);out[label]=(out[label]||0)+amount;return out;},{});}
export default buildHistoricalStatistics;

// ===============================================
// File: src/learning/performance.analyser.js
// Purpose: Compute descriptive statistics from completed PAPER simulation trades.
// ===============================================

const number=(v)=>Number.isFinite(Number(v))?Number(v):null;
export function analysePerformance(trades=[]){if(!Array.isArray(trades))throw new TypeError('Trades must be an array.');const completed=trades.filter(t=>t&&['CLOSED','COMPLETED'].includes(t.status)&&number(t.realizedPnl)!==null);const pnls=completed.map(t=>number(t.realizedPnl));const wins=pnls.filter(v=>v>0),losses=pnls.filter(v=>v<0);const sum=a=>a.reduce((x,y)=>x+y,0);const grossProfit=sum(wins),grossLoss=Math.abs(sum(losses));return {mode:'PAPER',sampleSize:pnls.length,wins:wins.length,losses:losses.length,breakeven:pnls.length-wins.length-losses.length,winRate:pnls.length?wins.length/pnls.length:null,netPnl:sum(pnls),averagePnl:pnls.length?sum(pnls)/pnls.length:null,averageWin:wins.length?grossProfit/wins.length:null,averageLoss:losses.length?grossLoss/losses.length:null,profitFactor:grossLoss===0?(grossProfit>0?null:0):grossProfit/grossLoss,calculatedAt:new Date().toISOString()};}
export default analysePerformance;

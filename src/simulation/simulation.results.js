// ===============================================
// File: src/simulation/simulation.results.js
// Purpose: Aggregate completed paper trades into descriptive outcome statistics.
// ===============================================


export class SimulationResults {
  summarize(trades=[]) { if(!Array.isArray(trades))throw new TypeError('trades must be an array.');const completed=trades.filter(t=>t.status==='CLOSED'&&typeof t.realizedPnl==='number'&&Number.isFinite(t.realizedPnl));const wins=completed.filter(t=>Number(t.realizedPnl)>0),losses=completed.filter(t=>Number(t.realizedPnl)<0);const total=completed.reduce((s,t)=>s+Number(t.realizedPnl),0);return {mode:'PAPER',tradeCount:completed.length,winCount:wins.length,lossCount:losses.length,winRate:completed.length?wins.length/completed.length:null,netPnl:total,averagePnl:completed.length?total/completed.length:null,grossProfit:wins.reduce((s,t)=>s+Number(t.realizedPnl),0),grossLoss:losses.reduce((s,t)=>s+Math.abs(Number(t.realizedPnl)),0)}; }
}
export default SimulationResults;

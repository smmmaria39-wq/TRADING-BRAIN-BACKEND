// Deterministic summaries of completed PAPER positions.
export class SimulationResults {
  summarize(trades=[]) {
    if(!Array.isArray(trades)) throw new TypeError('trades must be an array.');
    const seen=new Set();
    const completed=trades.filter(t=>t&&t.mode==='PAPER'&&t.status==='CLOSED'&&typeof t.realizedPnl==='number'&&Number.isFinite(t.realizedPnl)&&(!t.positionId||(!seen.has(t.positionId)&&seen.add(t.positionId))));
    const wins=completed.filter(t=>t.realizedPnl>0),losses=completed.filter(t=>t.realizedPnl<0),sum=xs=>xs.reduce((s,t)=>s+t.realizedPnl,0),total=sum(completed);
    const grossProfit=sum(wins),grossLoss=Math.abs(sum(losses));
    return {mode:'PAPER',tradeCount:completed.length,winCount:wins.length,lossCount:losses.length,winRate:completed.length?wins.length/completed.length:null,netPnl:total,averagePnl:completed.length?total/completed.length:null,grossProfit,grossLoss,profitFactor:grossLoss>0?grossProfit/grossLoss:(grossProfit>0?null:0),computedAt:new Date().toISOString()};
  }
}
export default SimulationResults;

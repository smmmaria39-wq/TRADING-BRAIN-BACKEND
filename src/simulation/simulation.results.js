// Deterministic PAPER backtest metrics. Results exclude open and duplicate positions.
export class SimulationResults {
 summarize(trades=[]) {
  if(!Array.isArray(trades))throw new TypeError('trades must be an array.');
  const seen=new Set();
  const completed=trades.filter(t=>{if(!t||t.mode!=='PAPER'||t.status!=='CLOSED'||typeof t.realizedPnl!=='number'||!Number.isFinite(t.realizedPnl))return false;if(t.positionId){if(seen.has(t.positionId))return false;seen.add(t.positionId);}return true;});
  const wins=completed.filter(t=>t.realizedPnl>0),losses=completed.filter(t=>t.realizedPnl<0),sum=xs=>xs.reduce((s,t)=>s+t.realizedPnl,0),netPnl=sum(completed),grossProfit=sum(wins),grossLoss=Math.abs(sum(losses));
  const returns=completed.map(t=>t.returnFraction).filter(Number.isFinite);
  return {mode:'PAPER',tradeCount:completed.length,winCount:wins.length,lossCount:losses.length,breakevenCount:completed.length-wins.length-losses.length,winRate:completed.length?wins.length/completed.length:null,netPnl,averagePnl:completed.length?netPnl/completed.length:null,grossProfit,grossLoss,profitFactor:grossLoss>0?grossProfit/grossLoss:(grossProfit>0?null:0),averageReturn:returns.length?returns.reduce((a,b)=>a+b,0)/returns.length:null,computedAt:new Date().toISOString()};
 }
 summarizeEquityCurve(points=[]){
  if(!Array.isArray(points)||points.some(p=>!p||!Number.isFinite(p.equity)||p.equity<0))throw new TypeError('Equity curve must contain finite non-negative equity values.');
  let peak=-Infinity,maxDrawdown=0,maxDrawdownFraction=0;
  const curve=points.map(p=>{peak=Math.max(peak,p.equity);const dd=peak-p.equity,frac=peak>0?dd/peak:0;maxDrawdown=Math.max(maxDrawdown,dd);maxDrawdownFraction=Math.max(maxDrawdownFraction,frac);return {...p,peakEquity:peak,drawdown:dd,drawdownFraction:frac};});
  return {equityCurve:curve,maxDrawdown,maxDrawdownFraction,startingEquity:curve[0]?.equity??null,endingEquity:curve.at(-1)?.equity??null};
 }
 buildBacktestReport({trades=[],equityCurve=[],metadata={}}={}){return {...this.summarize(trades),...this.summarizeEquityCurve(equityCurve),metadata:{...metadata},generatedAt:new Date().toISOString(),mode:'PAPER'};}
}
export default SimulationResults;

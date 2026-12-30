// PAPER-only coordinator and chronological historical replay. No broker order API is used.
export class PaperTradingEngine {
 constructor({mode='PAPER',safetyGuard,riskEngine,execution,positionManager,virtualAccount,simulationResults}={}){
  if(mode!=='PAPER')throw new Error('PaperTradingEngine refuses non-PAPER mode.');
  for(const [key,value] of Object.entries({safetyGuard,riskEngine,execution,positionManager,virtualAccount}))if(!value)throw new TypeError(`${key} is required.`);
  Object.assign(this,{guard:safetyGuard,risk:riskEngine,execution,positions:positionManager,account:virtualAccount,simulationResults});
 }
 async processCandidate(candidate,context={}){
  if(!candidate||candidate.status!=='CANDIDATE'||candidate.active===false)return {accepted:false,status:'NO_TRADE',reason:'NOT_AN_ACTIVE_CANDIDATE',mode:'PAPER'};
  const side=candidate.direction==='BULLISH'?'BUY':candidate.direction==='BEARISH'?'SELL':null;
  if(!side)return {accepted:false,status:'NO_TRADE',reason:'INVALID_DIRECTION',mode:'PAPER'};
  if(!Number.isFinite(candidate.entryPrice)||!Number.isFinite(candidate.stopLoss)||!Number.isFinite(candidate.takeProfit))return {accepted:false,status:'NO_TRADE',reason:'TRADE_PLAN_NOT_CONFIGURED',mode:'PAPER'};
  const account=context.account||this.account.snapshot();
  await this.guard.assertAllowed({...context,candidate,account,mode:'PAPER'});
  const risk=context.approvedRisk||await this.risk.evaluate({...context,candidate,account,mode:'PAPER'});
  if(!risk?.allowed||!Number.isFinite(risk.size)||risk.size<=0)return {accepted:false,status:'NO_TRADE',reason:'RISK_BLOCKED',risk,mode:'PAPER'};
  const quote=context.quote||{},referencePrice=Number(candidate.entryPrice??quote.mid??quote.price);
  const fill=this.execution.simulate({side,referencePrice,quote,context});
  if(!fill||fill.mode!=='PAPER'||fill.simulated!==true||!Number.isFinite(fill.assumedFillPrice)||fill.assumedFillPrice<=0)throw new Error('Invalid simulated fill; candidate rejected.');
  const position=await this.positions.open({...candidate,direction:side==='BUY'?'LONG':'SHORT',size:risk.size,entryPrice:fill.assumedFillPrice,execution:fill,exposure:risk.exposure,decisionId:candidate.decisionId,mode:'PAPER'});
  return {accepted:true,status:'OPEN',mode:'PAPER',position,fill,risk};
 }
 /** Replay one completed candle at a time. evaluate receives history only through the current candle. */
 async runHistoricalBacktest({candles,evaluate,onCandle,initialEquity,runId='paper-backtest',metadata={}}={}){
  if(!Array.isArray(candles)||!candles.length)throw new Error('Historical backtest requires candles.');
  if(typeof evaluate!=='function')throw new TypeError('A candle evaluation callback is required.');
  if(!Number.isFinite(initialEquity)||initialEquity<=0)throw new Error('A positive configured initial virtual equity is required.');
  const ordered=candles.map(c=>({...c}));
  for(let i=0;i<ordered.length;i++){
   const c=ordered[i];
   if(!c||!Number.isFinite(Number(c.timestamp))||!['open','high','low','close'].every(k=>Number.isFinite(Number(c[k])))||Number(c.high)<Math.max(Number(c.open),Number(c.close),Number(c.low))||Number(c.low)>Math.min(Number(c.open),Number(c.close),Number(c.high)))throw new Error(`Invalid historical candle at index ${i}.`);
   if(i&&Number(c.timestamp)<=Number(ordered[i-1].timestamp))throw new Error('Historical candles must be strictly chronological and unique.');
   if(c.complete===false||c.closed===false)throw new Error('Historical replay accepts completed candles only.');
  }
  const equityCurve=[{timestamp:ordered[0].timestamp,equity:initialEquity}],decisions=[];
  for(let i=0;i<ordered.length;i++){
   const candle=ordered[i],history=ordered.slice(0,i+1).map(c=>({...c}));
   const decision=await evaluate({candle:{...candle},history,barIndex:i,runId,mode:'PAPER'});
   if(decision&&decision.status==='CANDIDATE')decisions.push(await this.processCandidate(decision,{mode:'PAPER',historical:true,candle:{...candle},timestamp:candle.timestamp,backtestRunId:runId}));
   if(onCandle)await onCandle({candle:{...candle},history,barIndex:i,decision,positions:await this.positions.list({status:'OPEN'}),mode:'PAPER'});
   const snapshot=typeof this.account.snapshot==='function'?this.account.snapshot():null;
   const equity=Number(snapshot?.equity??initialEquity);
   if(!Number.isFinite(equity)||equity<0)throw new Error('Backtest produced an invalid virtual equity value.');
   equityCurve.push({timestamp:candle.timestamp,equity});
  }
  const positions=await this.positions.list({status:'CLOSED',limit:5000});
  const report=this.simulationResults?.buildBacktestReport?this.simulationResults.buildBacktestReport({trades:positions,equityCurve,metadata:{...metadata,runId,candleCount:ordered.length,firstTimestamp:ordered[0].timestamp,lastTimestamp:ordered.at(-1).timestamp}}):{mode:'PAPER',tradeCount:positions.length,equityCurve,metadata:{...metadata,runId,candleCount:ordered.length}};
  return {mode:'PAPER',runId,decisions,report};
 }
}
export default PaperTradingEngine;

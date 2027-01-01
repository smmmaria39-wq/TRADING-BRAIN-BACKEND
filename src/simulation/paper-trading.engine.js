// ===============================================
// File: src/simulation/paper-trading.engine.js
// Purpose: Open virtual positions only from explicit APPROVED PAPER commands.
// ===============================================
export class PaperTradingEngine {
  constructor({mode='PAPER',safetyGuard,riskEngine,execution,positionManager,virtualAccount}={}) {
    if(mode!=='PAPER')throw new Error('PaperTradingEngine refuses non-PAPER mode.');for(const [k,v] of Object.entries({safetyGuard,riskEngine,execution,positionManager,virtualAccount}))if(!v)throw new TypeError(`${k} is required.`);this.guard=safetyGuard;this.risk=riskEngine;this.execution=execution;this.positions=positionManager;this.account=virtualAccount;
  }
  async runHistoricalBacktest({ candles, initialEquity, evaluate } = {}) {
    if (!Number.isFinite(initialEquity) || initialEquity <= 0) throw new Error('A positive initial virtual equity is required.');
    if (!Array.isArray(candles) || candles.length === 0 || typeof evaluate !== 'function') throw new Error('Chronological candles and an evaluator are required.');
    let previous = -Infinity;
    for (const candle of candles) {
      const timestamp = typeof candle?.timestamp === 'number' ? candle.timestamp : Date.parse(candle?.timestamp);
      const values = ['open','high','low','close'].map(k => Number(candle?.[k]));
      if (!Number.isFinite(timestamp) || timestamp <= previous) throw new Error('Historical candles must be strictly chronological.');
      previous = timestamp;
      const [open,high,low,close] = values;
      if (!values.every(Number.isFinite) || [open,high,low,close].some(v => v <= 0) || high < Math.max(open,close,low) || low > Math.min(open,close,high)) throw new Error('Invalid historical candle OHLC geometry.');
    }
    const history = [], decisions = [], equityCurve = [{ timestamp: candles[0].timestamp, equity: initialEquity }];
    for (const candle of candles) {
      history.push(structuredClone(candle));
      const decision = await evaluate({ history: history.map(item => structuredClone(item)), candle: structuredClone(candle), mode: 'PAPER' });
      decisions.push(decision ?? null);
      const snapshot = this.account?.snapshot?.();
      if (snapshot && Number.isFinite(snapshot.equity)) equityCurve.push({ timestamp: candle.timestamp, equity: snapshot.equity });
    }
    return { mode: 'PAPER', simulated: true, decisions, report: { metadata: { candleCount: candles.length, initialEquity, endingEquity: equityCurve.at(-1)?.equity ?? initialEquity }, equityCurve } };
  }
  async processCandidate(candidate,context={}) {
    if(candidate?.status==='CANDIDATE')return {accepted:false,status:'NO_TRADE',reason:'CANDIDATE_IS_NOT_AN_EXECUTION_COMMAND',mode:'PAPER'};
    if(!candidate||candidate.status!=='APPROVED'||candidate.mode!=='PAPER'||candidate.executionMode!=='PAPER')return {accepted:false,status:'NO_TRADE',reason:'EXPLICIT_PAPER_APPROVAL_REQUIRED',mode:'PAPER'};
    const plan=candidate.tradePlan||candidate,side=candidate.direction;if(!['BUY','SELL'].includes(side))return {accepted:false,status:'NO_TRADE',reason:'INVALID_DIRECTION',mode:'PAPER'};
    const account=context.account||this.account.snapshot();await this.guard.assertAllowed({...context,candidate,account,mode:'PAPER'});
    const positions=await this.positions.list({status:'OPEN',limit:500});const risk=await this.risk.evaluate({...context,candidate,positions,account,mode:'PAPER'});if(!risk.allowed)return {accepted:false,status:'NO_TRADE',reason:'RISK_BLOCKED',risk,mode:'PAPER'};
    const quote=context.quote||{},fill=this.execution.simulate({side,referencePrice:Number(plan.entryPrice),quote,context:{...context,symbol:candidate.symbol,size:risk.size}});
    if(fill.mode!=='PAPER'||fill.simulated!==true)throw new Error('Non-PAPER fill rejected.');
    const position=await this.positions.open({...candidate,symbol:candidate.symbol,direction:side==='BUY'?'LONG':'SHORT',size:risk.size,entryPrice:fill.assumedFillPrice,stopLoss:Number(plan.stopLoss),takeProfit:Number(plan.takeProfit),riskAmount:risk.riskAmount,marginUsed:risk.marginUsed,execution:fill,commission:fill.commission,swap:fill.swap,mode:'PAPER'});
    return {accepted:true,status:'OPEN',mode:'PAPER',position,fill,risk};
  }
}
export default PaperTradingEngine;

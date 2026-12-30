// ===============================================
// File: src/risk/risk.engine.js
// Purpose: Apply the approved PAPER position, aggregate-risk, margin and drawdown limits.
// ===============================================
export class RiskEngine {
  constructor({mode='PAPER',safetyGuard,lotSizeManager,drawdownManager,positionLimits,stopLossManager,maxAggregateRisk=0.015,maxInstrumentRisk=0.005,maxTotalMargin=0.20,maxInstrumentMargin=0.10}={}) {
    if(mode!=='PAPER')throw new Error('RiskEngine supports PAPER mode only.');for(const [n,v] of Object.entries({safetyGuard,lotSizeManager,drawdownManager,positionLimits,stopLossManager}))if(!v)throw new TypeError(`${n} is required.`);
    for(const [n,v] of Object.entries({maxAggregateRisk,maxInstrumentRisk,maxTotalMargin,maxInstrumentMargin}))if(!Number.isFinite(v)||v<=0||v>=1)throw new Error(`${n} must be a positive fraction.`);
    this.guard=safetyGuard;this.sizer=lotSizeManager;this.drawdown=drawdownManager;this.limits=positionLimits;this.stops=stopLossManager;this.caps={maxAggregateRisk,maxInstrumentRisk,maxTotalMargin,maxInstrumentMargin};
  }
  async evaluate({candidate,positions=[],activeCandidates=[],account,marketData,controls,instrument}={}) {
    const reasons=[];if(!candidate||!account)return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,reasons:['CANDIDATE_OR_ACCOUNT_MISSING']};
    try{await this.guard.assertAllowed({candidate,marketData,controls,account,mode:'PAPER'});}catch(e){reasons.push(...(e.reasons||['SAFETY_GUARD_BLOCKED']));}
    const plan=candidate.tradePlan||candidate,side=['BUY','BULLISH'].includes(candidate.direction)?'LONG':['SELL','BEARISH'].includes(candidate.direction)?'SHORT':null;if(!side)reasons.push('INVALID_DIRECTION');
    const entry=Number(plan.entryPrice),stop=Number(plan.stopLoss),target=Number(plan.takeProfit);let stopCheck;
    try{stopCheck=this.stops.validate({direction:side,entryPrice:entry,stopLoss:stop});if(!stopCheck.valid)reasons.push(...stopCheck.reasons);}catch{reasons.push('INVALID_STOP_LOSS');}
    const rr=Math.abs(target-entry)/Math.abs(entry-stop);if(!Number.isFinite(rr)||rr<1.5)reasons.push('REWARD_RISK_BELOW_1_5');
    const limitCheck=this.limits.evaluate({positions,symbol:candidate.symbol,activeCandidates});if(!limitCheck.allowed)reasons.push(...limitCheck.reasons);
    let dd;try{dd=this.drawdown.evaluate({peakEquity:Number(account.peakEquity),currentEquity:Number(account.equity),dailyStartingEquity:Number(account.dailyStartingEquity),dailyRealizedPnl:Number(account.dailyRealizedPnl),dailyUnrealizedPnl:Number(account.dailyUnrealizedPnl)});if(dd.breached||dd.dailyLossBreached)reasons.push('DAILY_DRAWDOWN_LIMIT');}catch{reasons.push('INCOMPLETE_ACCOUNT_EQUITY_OR_DAILY_PNL');}
    if(reasons.length)return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,stopCheck,limitCheck,drawdown:dd,reasons};
    const sizing=this.sizer.calculate({virtualEquity:Number(account.equity),entryPrice:entry,stopLoss:stop,instrument:instrument||marketData?.instrument||{},accountCurrency:account.currency});if(!sizing.allowed)return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,sizing,reasons:[sizing.reason]};
    const equity=Number(account.equity),proposedRisk=sizing.estimatedRisk,open=positions.filter(p=>p?.status==='OPEN'),riskOf=p=>Number(p.riskAmount),marginOf=p=>Number(p.marginUsed);
    if(!Number.isFinite(equity)||equity<=0)return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,reasons:['INVALID_ACCOUNT_EQUITY']};
    if(open.some(p=>!Number.isFinite(riskOf(p))||!Number.isFinite(marginOf(p))))return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,reasons:['EXISTING_POSITION_RISK_OR_MARGIN_UNKNOWN']};
    const totalRisk=open.reduce((s,p)=>s+riskOf(p),0),sameRisk=open.filter(p=>p.symbol===candidate.symbol).reduce((s,p)=>s+riskOf(p),0);
    if(totalRisk+proposedRisk>equity*this.caps.maxAggregateRisk)reasons.push('AGGREGATE_OPEN_RISK_LIMIT');if(sameRisk+proposedRisk>equity*this.caps.maxInstrumentRisk)reasons.push('INSTRUMENT_OPEN_RISK_LIMIT');if(proposedRisk>equity*0.005)reasons.push('POSITION_RISK_LIMIT');
    const marginPerLot=Number((instrument||marketData?.instrument||{}).marginPerLot);if(!Number.isFinite(marginPerLot)||marginPerLot<=0)return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,sizing,reasons:['MARGIN_SPECIFICATION_UNAVAILABLE']};
    const proposedMargin=marginPerLot*sizing.size,totalMargin=open.reduce((s,p)=>s+marginOf(p),0),sameMargin=open.filter(p=>p.symbol===candidate.symbol).reduce((s,p)=>s+marginOf(p),0);
    if(totalMargin+proposedMargin>equity*this.caps.maxTotalMargin)reasons.push('TOTAL_MARGIN_LIMIT');if(sameMargin+proposedMargin>equity*this.caps.maxInstrumentMargin)reasons.push('INSTRUMENT_MARGIN_LIMIT');
    return {allowed:reasons.length===0,status:reasons.length?'NO_TRADE':'APPROVED',mode:'PAPER',size:reasons.length?0:sizing.size,riskAmount:proposedRisk,marginUsed:proposedMargin,sizing,stopCheck,limitCheck,drawdown:dd,reasons};
  }
}
export default RiskEngine;

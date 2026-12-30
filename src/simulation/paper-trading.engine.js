// PAPER-only coordinator for validated virtual decisions. No broker order API is used.
export class PaperTradingEngine {
  constructor({mode='PAPER',safetyGuard,riskEngine,execution,positionManager,virtualAccount}={}) {
    if(mode!=='PAPER') throw new Error('PaperTradingEngine refuses non-PAPER mode.');
    for(const [key,value] of Object.entries({safetyGuard,riskEngine,execution,positionManager,virtualAccount})) if(!value) throw new TypeError(`${key} is required.`);
    Object.assign(this,{guard:safetyGuard,risk:riskEngine,execution,positions:positionManager,account:virtualAccount});
  }
  async processCandidate(candidate,context={}) {
    if(!candidate||candidate.status!=='CANDIDATE'||candidate.active===false) return {accepted:false,status:'NO_TRADE',reason:'NOT_AN_ACTIVE_CANDIDATE',mode:'PAPER'};
    const side=candidate.direction==='BULLISH'?'BUY':candidate.direction==='BEARISH'?'SELL':null;
    if(!side) return {accepted:false,status:'NO_TRADE',reason:'INVALID_DIRECTION',mode:'PAPER'};
    if(!Number.isFinite(candidate.entryPrice)||!Number.isFinite(candidate.stopLoss)||!Number.isFinite(candidate.takeProfit)) return {accepted:false,status:'NO_TRADE',reason:'TRADE_PLAN_NOT_CONFIGURED',mode:'PAPER'};
    const account=context.account||this.account.snapshot();
    await this.guard.assertAllowed({...context,candidate,account,mode:'PAPER'});
    const risk=context.approvedRisk||await this.risk.evaluate({...context,candidate,account,mode:'PAPER'});
    if(!risk?.allowed||!Number.isFinite(risk.size)||risk.size<=0) return {accepted:false,status:'NO_TRADE',reason:'RISK_BLOCKED',risk,mode:'PAPER'};
    const quote=context.quote||{}; const referencePrice=Number(candidate.entryPrice??quote.mid??quote.price);
    const fill=this.execution.simulate({side,referencePrice,quote,context});
    if(!fill||fill.mode!=='PAPER'||fill.simulated!==true||!Number.isFinite(fill.assumedFillPrice)||fill.assumedFillPrice<=0) throw new Error('Invalid simulated fill; candidate rejected.');
    const position=await this.positions.open({...candidate,direction:side==='BUY'?'LONG':'SHORT',size:risk.size,entryPrice:fill.assumedFillPrice,execution:fill,exposure:risk.exposure,decisionId:candidate.decisionId,mode:'PAPER'});
    return {accepted:true,status:'OPEN',mode:'PAPER',position,fill,risk};
  }
}
export default PaperTradingEngine;

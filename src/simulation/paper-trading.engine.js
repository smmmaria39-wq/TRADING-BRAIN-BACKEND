// ===============================================
// File: src/simulation/paper-trading.engine.js
// Purpose: Coordinate the virtual position lifecycle behind mandatory PAPER-mode and risk gates.
// ===============================================


export class PaperTradingEngine {
  constructor({ mode='PAPER', safetyGuard, riskEngine, execution, positionManager, virtualAccount }={}) { if(mode!=='PAPER')throw new Error('PaperTradingEngine refuses non-PAPER mode.');for(const [k,v] of Object.entries({safetyGuard,riskEngine,execution,positionManager,virtualAccount}))if(!v)throw new TypeError(`${k} is required.`);this.guard=safetyGuard;this.risk=riskEngine;this.execution=execution;this.positions=positionManager;this.account=virtualAccount; }
  async processCandidate(candidate,context={}) { if(!candidate||candidate.status!=='CANDIDATE')return {accepted:false,reason:'NOT_A_CANDIDATE'};await this.guard.assertAllowed({...context,candidate});const risk=await this.risk.evaluate({...context,candidate});if(!risk.allowed)return {accepted:false,reason:'RISK_BLOCKED',risk};const side=candidate.direction==='BULLISH'?'BUY':candidate.direction==='BEARISH'?'SELL':null;if(!side)return {accepted:false,reason:'INVALID_DIRECTION'};const fill=this.execution.simulate({side,referencePrice:Number(candidate.entryPrice),quote:context.quote,context});const position=await this.positions.open({...candidate,direction:side==='BUY'?'LONG':'SHORT',size:risk.size,entryPrice:fill.assumedFillPrice,execution:fill,exposure:risk.exposure});return {accepted:true,mode:'PAPER',position,fill,risk}; }
}
export default PaperTradingEngine;

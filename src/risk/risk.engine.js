// ===============================================
// File: src/risk/risk.engine.js
// Purpose: Central fail-closed PAPER-only risk gate.
// ===============================================
export class RiskEngine {
  constructor({mode='PAPER',safetyGuard,lotSizeManager,exposureManager,drawdownManager,positionLimits,stopLossManager,dataQualityCheck,exposureCalculator}={}) {
    if(mode!=='PAPER') throw new Error('RiskEngine supports PAPER mode only.');
    for(const [name,value] of Object.entries({safetyGuard,lotSizeManager,exposureManager,drawdownManager,positionLimits,stopLossManager})) if(!value) throw new TypeError(`${name} is required.`);
    if(typeof dataQualityCheck!=='function'||typeof exposureCalculator!=='function') throw new Error('dataQualityCheck and exposureCalculator must be injected.');
    Object.assign(this,{guard:safetyGuard,sizeManager:lotSizeManager,exposureManager,drawdownManager,positionLimits,stopManager:stopLossManager,dataQualityCheck,exposureCalculator});
  }
  async evaluate({candidate,positions=[],activeCandidates=[],account,marketData,controls}={}) {
    if(!candidate||!account) return this.reject('CANDIDATE_AND_VIRTUAL_ACCOUNT_REQUIRED');
    if(account.mode&&account.mode!=='PAPER') return this.reject('NON_PAPER_ACCOUNT_REJECTED');
    try { await this.guard.assertAllowed({candidate,account,marketData,controls,mode:'PAPER'}); }
    catch(error) { return this.reject(...(error.reasons||['SAFETY_GATE_BLOCKED'])); }
    const reasons=[];
    if(!['BULLISH','BEARISH'].includes(candidate.direction)) reasons.push('INVALID_CANDIDATE_DIRECTION');
    if(await this.dataQualityCheck({candidate,marketData})!==true) reasons.push('DATA_QUALITY_FAILED');
    const stop=this.stopManager.validate({direction:candidate.direction==='BULLISH'?'LONG':'SHORT',entryPrice:Number(candidate.entryPrice),stopLoss:Number(candidate.stopLoss)});
    if(!stop.valid) reasons.push(...(stop.reasons||['INVALID_STOP_LOSS']));
    const limits=this.positionLimits.evaluate({positions,symbol:candidate.symbol,activeCandidates});
    if(!limits.allowed) reasons.push(...limits.reasons);
    let drawdown=null;
    try { drawdown=this.drawdownManager.evaluate({peakEquity:Number(account.peakEquity??account.equity),currentEquity:Number(account.equity),dailyStartingEquity:account.dailyStartingEquity,dailyRealizedPnl:account.dailyRealizedPnl??0}); if(drawdown.breached) reasons.push('DRAWDOWN_LIMIT'); if(drawdown.dailyLossBreached) reasons.push('DAILY_LOSS_LIMIT'); }
    catch { reasons.push('INVALID_ACCOUNT_EQUITY'); }
    let sizing={allowed:false,size:0,reason:'NOT_CALCULATED'}, exposure=null;
    if(!reasons.length) { sizing=this.sizeManager.calculate({virtualEquity:Number(account.equity),entryPrice:Number(candidate.entryPrice),stopLoss:Number(candidate.stopLoss),instrument:marketData?.instrument??marketData?.metadata??{}}); if(!sizing.allowed) reasons.push(sizing.reason||'POSITION_SIZE_REJECTED'); }
    if(!reasons.length) { exposure=await this.exposureCalculator({candidate,size:sizing.size,marketData}); const check=this.exposureManager.evaluate({positions,symbol:candidate.symbol,proposedExposure:exposure}); if(!check.allowed) reasons.push(...check.reasons); }
    if(controls?.mode&&controls.mode!=='PAPER') reasons.push('UNSUPPORTED_MODE');
    return {allowed:reasons.length===0,status:reasons.length?'NO_TRADE':'APPROVED',mode:'PAPER',size:reasons.length?0:sizing.size,exposure:reasons.length?null:exposure,stop,limits,drawdown,sizing,reasons};
  }
  reject(...reasons) { return {allowed:false,status:'NO_TRADE',mode:'PAPER',size:0,exposure:null,reasons:reasons.length?reasons:['RISK_GATE_REJECTED']}; }
}
export default RiskEngine;

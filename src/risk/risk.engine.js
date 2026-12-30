// ===============================================
// File: src/risk/risk.engine.js
// Purpose: Central fail-closed PAPER-only risk gate for data quality, stops, exposure, drawdown and virtual size.
// ===============================================
export class RiskEngine {
  constructor({ mode = 'PAPER', safetyGuard, lotSizeManager, exposureManager, drawdownManager, positionLimits, stopLossManager, dataQualityCheck, exposureCalculator } = {}) {
    if (mode !== 'PAPER') throw new Error('RiskEngine supports PAPER mode only.');
    for (const [name, value] of Object.entries({ safetyGuard, lotSizeManager, exposureManager, drawdownManager, positionLimits, stopLossManager })) if (!value) throw new TypeError(`${name} is required.`);
    if (typeof dataQualityCheck !== 'function' || typeof exposureCalculator !== 'function') throw new Error('dataQualityCheck and exposureCalculator must be injected.');
    this.guard=safetyGuard; this.sizeManager=lotSizeManager; this.exposureManager=exposureManager; this.drawdownManager=drawdownManager; this.positionLimits=positionLimits; this.stopManager=stopLossManager; this.dataQualityCheck=dataQualityCheck; this.exposureCalculator=exposureCalculator;
  }
  async evaluate({ candidate, positions = [], activeCandidates = [], account, marketData, controls } = {}) {
    if (!candidate || !account) throw new Error('candidate and virtual account snapshot are required.');
    await this.guard.assertAllowed({candidate,marketData,controls});
    const reasons=[];
    if (!['BULLISH','BEARISH'].includes(candidate.direction)) reasons.push('INVALID_CANDIDATE_DIRECTION');
    if (await this.dataQualityCheck({candidate,marketData}) !== true) reasons.push('DATA_QUALITY_FAILED');
    const stop=this.stopManager.validate({direction:candidate.direction==='BULLISH'?'LONG':'SHORT',entryPrice:Number(candidate.entryPrice),stopLoss:Number(candidate.stopLoss)});
    if (!stop.valid) reasons.push(...stop.reasons);
    const limits=this.positionLimits.evaluate({positions,symbol:candidate.symbol,activeCandidates});
    if (!limits.allowed) reasons.push(...limits.reasons);
    let drawdown;
    try { drawdown=this.drawdownManager.evaluate({peakEquity:Number(account.peakEquity ?? account.equity),currentEquity:Number(account.equity),dailyStartingEquity:account.dailyStartingEquity,dailyRealizedPnl:account.dailyRealizedPnl ?? 0}); if(drawdown.breached) reasons.push('DRAWDOWN_LIMIT'); if(drawdown.dailyLossBreached) reasons.push('DAILY_LOSS_LIMIT'); if(drawdown.breached || drawdown.dailyLossBreached) await this.drawdownManager.enforce({peakEquity:Number(account.peakEquity ?? account.equity),currentEquity:Number(account.equity),dailyStartingEquity:account.dailyStartingEquity,dailyRealizedPnl:account.dailyRealizedPnl ?? 0}); }
    catch { reasons.push('INVALID_ACCOUNT_EQUITY'); }
    let sizing={allowed:false,size:0,reason:'NOT_CALCULATED'};
    if (!reasons.length) {
      sizing=this.sizeManager.calculate({virtualEquity:Number(account.equity),entryPrice:Number(candidate.entryPrice),stopLoss:Number(candidate.stopLoss),instrument:marketData?.instrument ?? marketData?.metadata ?? {}});
      if (!sizing.allowed) reasons.push(sizing.reason || 'POSITION_SIZE_REJECTED');
    }
    let exposure;
    if (!reasons.length) {
      exposure=await this.exposureCalculator({candidate,size:sizing.size,marketData});
      const exposureCheck=this.exposureManager.evaluate({positions,symbol:candidate.symbol,proposedExposure:exposure});
      if (!exposureCheck.allowed) reasons.push(...exposureCheck.reasons);
    }
    if (controls && (controls.mode && controls.mode !== 'PAPER')) reasons.push('UNSUPPORTED_MODE');
    return {allowed:reasons.length===0,status:reasons.length===0?'APPROVED':'NO_TRADE',mode:'PAPER',size:reasons.length?0:sizing.size,exposure:reasons.length?null:exposure,stop,limits,drawdown,sizing,reasons};
  }
}
export default RiskEngine;

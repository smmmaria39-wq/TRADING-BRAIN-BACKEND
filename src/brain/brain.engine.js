// ===============================================
// File: src/brain/brain.engine.js
// Purpose: Orchestrates validated M5/M15 analysis and PAPER-only simulation.
// ===============================================
export class BrainEngine {
  constructor({ state, timeframeManager, m5Engine, m15Engine, strategyManager,
    decisionEngine, decisionCoordinator, riskEngine, paperTradingEngine,
    settingsProvider, healthMonitor, accountProvider = null,
    positionsProvider = null, controlsProvider = null } = {}) {
    const required = { state, timeframeManager, m5Engine, m15Engine, strategyManager,
      decisionEngine, decisionCoordinator, riskEngine, paperTradingEngine,
      settingsProvider, healthMonitor };
    for (const [name, value] of Object.entries(required)) if (!value) throw new Error(`BrainEngine requires dependency: ${name}`);
    this.state=state; this.timeframeManager=timeframeManager; this.m5Engine=m5Engine;
    this.m15Engine=m15Engine; this.strategyManager=strategyManager;
    this.decisionEngine=decisionEngine; this.decisionCoordinator=decisionCoordinator;
    this.riskEngine=riskEngine; this.paperTradingEngine=paperTradingEngine;
    this.settingsProvider=settingsProvider; this.healthMonitor=healthMonitor;
    this.accountProvider=accountProvider; this.positionsProvider=positionsProvider;
    this.controlsProvider=controlsProvider; this.cycleLocks=new Map();
  }
  async start() {
    const settings=await this.settingsProvider.getSettings(); this.assertPaperMode(settings);
    if(settings.enabled!==true) throw new Error('Brain is disabled in system settings.');
    const ready=await this.healthMonitor.checkReadiness();
    if(!ready?.ready) throw new Error(`Brain cannot start: ${ready?.reason || 'System not ready.'}`);
    return this.state.start();
  }
  async stop(reason='Manual stop') { return this.state.stop(reason); }
  async pause(reason='Manual pause') { return this.state.pause(reason); }
  async resume() {
    const settings=await this.settingsProvider.getSettings(); this.assertPaperMode(settings);
    if(settings.enabled!==true) throw new Error('Brain is disabled in system settings.');
    const ready=await this.healthMonitor.checkReadiness();
    if(!ready?.ready) throw new Error(`Brain cannot resume: ${ready?.reason || 'System not ready.'}`);
    return this.state.resume();
  }
  assertPaperMode(settings) {
    if(!settings || settings.mode!=='PAPER') { const e=new Error('TRADING-BRAIN supports PAPER mode only.'); e.code='UNSUPPORTED_MODE'; throw e; }
  }
  async processClosedM5Candle({symbol,candleId}={}) {
    const normalized=String(symbol||'').toUpperCase();
    if(!normalized||!candleId) throw new Error('Symbol and completed M5 candle ID are required.');
    if(this.state.status!=='RUNNING'||!this.state.enabled||this.state.paused) return {status:'SKIPPED',reason:'BRAIN_NOT_RUNNING',mode:'PAPER'};
    if(this.cycleLocks.has(normalized)) return {status:'SKIPPED',reason:'ANALYSIS_ALREADY_RUNNING',mode:'PAPER'};
    const task=this.runAnalysisCycle({symbol:normalized,candleId}); this.cycleLocks.set(normalized,task);
    try { return await task; } catch(error) { this.state.recordError(error); throw error; }
    finally { this.cycleLocks.delete(normalized); }
  }
  async runAnalysisCycle({symbol,candleId}) {
    const settings=await this.settingsProvider.getSettings(); this.assertPaperMode(settings);
    if(settings.enabled!==true) return {status:'SKIPPED',reason:'BRAIN_DISABLED_IN_SETTINGS',mode:'PAPER'};
    if(settings.paused===true||settings.emergencyStop===true) return {status:'SKIPPED',reason:'SYSTEM_SAFETY_CONTROL_ACTIVE',mode:'PAPER'};
    const readiness=await this.healthMonitor.checkReadiness();
    if(!readiness?.ready) { this.state.setStatus('DEGRADED'); return {status:'NO_TRADE',reason:'SYSTEM_NOT_READY',details:readiness?.reason??null,mode:'PAPER'}; }
    if(this.state.hasProcessedCandle(symbol,'M5',candleId)) return {status:'SKIPPED',reason:'M5_CANDLE_ALREADY_PROCESSED',mode:'PAPER'};
    // TimeframeManager's public contract is loadCombinedHistory({symbol,candleId}).
    const loaded=await this.timeframeManager.loadCombinedHistory({symbol,candleId});
    if(!loaded?.valid) return {status:'NO_TRADE',reason:loaded?.reason||'INVALID_TIMEFRAME_HISTORY',details:loaded?.details||null,mode:'PAPER'};
    const {M5:m5History,M15:m15History}=loaded.history;
    const latestM5=loaded.latest.M5, latestM15=loaded.latest.M15;
    if(this.state.hasProcessedPair?.(symbol,latestM5.candleId,latestM15.candleId)) return {status:'SKIPPED',reason:'CANDLE_PAIR_ALREADY_PROCESSED',mode:'PAPER'};
    const now=Date.parse(latestM5.closeTime);
    // M5/M15 engines require named arguments; passing raw arrays was a contract bug.
    const [m5Features,m15Features]=await Promise.all([
      this.m5Engine.analyze({symbol,candles:m5History,now}),
      this.m15Engine.analyze({symbol,candles:m15History,now})
    ]);
    if(m5Features?.status==='NO_CANDIDATE'||m15Features?.status==='NO_CANDIDATE') return {status:'NO_TRADE',reason:'TIMEFRAME_ANALYSIS_NOT_READY',details:{M5:m5Features?.reason,M15:m15Features?.reason},mode:'PAPER'};
    const [m5Strategies,m15Strategies]=await Promise.all([
      this.strategyManager.evaluate({symbol,timeframe:'M5',candle:latestM5,features:m5Features}),
      this.strategyManager.evaluate({symbol,timeframe:'M15',candle:latestM15,features:m15Features})
    ]);
    const m5Decision=this.decisionEngine.generate({symbol,timeframe:'M5',candleId:latestM5.candleId,strategyResults:m5Strategies.results});
    const m15Decision=this.decisionEngine.generate({symbol,timeframe:'M15',candleId:latestM15.candleId,strategyResults:m15Strategies.results});
    const decision=await this.decisionCoordinator.coordinate({symbol,
      m5Decision:{...m5Decision,status:m5Decision.outcome==='CANDIDATE_PROPOSAL'?'CANDIDATE':'NO_CANDIDATE'},
      m15Decision:{...m15Decision,status:m15Decision.outcome==='CANDIDATE_PROPOSAL'?'CANDIDATE':'NO_CANDIDATE'}});
    if(decision.status!=='CANDIDATE') {
      this.#markProcessed(symbol,latestM5,latestM15); this.state.recordAnalysis();
      return {status:'COMPLETED',decision,riskResult:{allowed:false,status:'NO_TRADE',reasons:decision.rejectionReasons||['NO_VALID_CANDIDATE'],mode:'PAPER'},mode:'PAPER',processedAt:new Date().toISOString()};
    }
    // A directional strategy proposal is not an executable plan. Never invent entry/SL/TP.
    if(!Number.isFinite(decision.entryPrice)||!Number.isFinite(decision.stopLoss)||!Number.isFinite(decision.takeProfit)) {
      const blocked={...decision,status:'NO_CANDIDATE',outcome:'NO_CANDIDATE',rejectionReasons:[...(decision.rejectionReasons||[]),'TRADE_PLAN_NOT_CONFIGURED']};
      await this.decisionCoordinator.rejectCandidate({symbol,decisionId:decision.decisionId,reasons:['TRADE_PLAN_NOT_CONFIGURED']});
      this.#markProcessed(symbol,latestM5,latestM15); this.state.recordAnalysis();
      return {status:'COMPLETED',decision:blocked,riskResult:{allowed:false,status:'NO_TRADE',reasons:['TRADE_PLAN_NOT_CONFIGURED'],mode:'PAPER'},mode:'PAPER',processedAt:new Date().toISOString()};
    }
    const account=await this.accountProvider?.();
    const positions=await this.positionsProvider?.()||[];
    const controls=await this.controlsProvider?.();
    if(!account) return {status:'NO_TRADE',reason:'VIRTUAL_ACCOUNT_UNAVAILABLE',mode:'PAPER'};
    const candidate={...decision,tradePlan:decision.tradePlan||{entryPrice:decision.entryPrice,stopLoss:decision.stopLoss,takeProfit:decision.takeProfit},direction:decision.direction==='BUY'?'BULLISH':'BEARISH',status:'CANDIDATE',mode:'PAPER'};
    const riskResult=await this.riskEngine.evaluate({candidate,account,positions,marketData:{history:loaded.history,quote:loaded.quote,instrument:loaded.instrument},controls});
    if(!riskResult?.allowed) {
      const blocked={...decision,status:'NO_CANDIDATE',outcome:'NO_CANDIDATE',rejectionReasons:[...(decision.rejectionReasons||[]),...(riskResult?.reasons||['RISK_GATE_REJECTED'])]};
      await this.decisionCoordinator.rejectCandidate({symbol,decisionId:decision.decisionId,reasons:riskResult?.reasons||['RISK_GATE_REJECTED']});
      this.#markProcessed(symbol,latestM5,latestM15); this.state.recordAnalysis();
      return {status:'COMPLETED',decision:blocked,riskResult,mode:'PAPER',processedAt:new Date().toISOString()};
    }
    const simulation=await this.paperTradingEngine.processCandidate(candidate,{account,positions,marketData:loaded.history,quote:loaded.quote,controls,approvedRisk:riskResult,mode:'PAPER'});
    if(!simulation?.accepted) {
      const blocked={...decision,status:'NO_CANDIDATE',outcome:'NO_CANDIDATE',rejectionReasons:[...(decision.rejectionReasons||[]),simulation?.reason||'PAPER_SIMULATION_REJECTED']};
      await this.decisionCoordinator.rejectCandidate({symbol,decisionId:decision.decisionId,reasons:[simulation?.reason||'PAPER_SIMULATION_REJECTED']});
      this.#markProcessed(symbol,latestM5,latestM15); this.state.recordAnalysis();
      return {status:'COMPLETED',decision:blocked,riskResult,simulation,mode:'PAPER',processedAt:new Date().toISOString()};
    }
    this.#markProcessed(symbol,latestM5,latestM15); this.state.recordAnalysis();
    return {status:'COMPLETED',decision,riskResult,simulation,mode:'PAPER',processedAt:new Date().toISOString()};
  }
  #markProcessed(symbol,m5,m15) { this.state.markCandleProcessed(symbol,'M5',m5.candleId); this.state.markCandleProcessed(symbol,'M15',m15.candleId); this.state.markPairProcessed?.(symbol,m5.candleId,m15.candleId); }
  getStatus() { return this.state.getSnapshot(); }
}
export default BrainEngine;

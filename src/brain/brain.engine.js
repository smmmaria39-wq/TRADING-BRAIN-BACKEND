// ===============================================
// File: src/brain/brain.engine.js
// Purpose: PAPER-only orchestration of validated M5/M15 analysis and risk-gated decisions.
// ===============================================
export class BrainEngine {
  constructor({state,timeframeManager,m5Engine,m15Engine,strategyManager,decisionEngine,decisionCoordinator,riskEngine,paperTradingEngine,settingsProvider,healthMonitor,accountProvider,positionsProvider,controlsProvider}={}) {
    const required={state,timeframeManager,m5Engine,m15Engine,strategyManager,decisionEngine,decisionCoordinator,riskEngine,paperTradingEngine,settingsProvider,healthMonitor};for(const [name,value] of Object.entries(required))if(!value)throw new Error(`BrainEngine requires dependency: ${name}`);
    Object.assign(this,{state,timeframeManager,m5Engine,m15Engine,strategyManager,decisionEngine,decisionCoordinator,riskEngine,paperTradingEngine,settingsProvider,healthMonitor,accountProvider,positionsProvider,controlsProvider});this.cycleLocks=new Map();
  }
  assertPaperMode(settings){if(!settings||settings.mode!=='PAPER')throw Object.assign(new Error('TRADING-BRAIN supports PAPER mode only.'),{code:'UNSUPPORTED_MODE'});}
  async start(){const settings=await this.settingsProvider.getSettings();this.assertPaperMode(settings);if(settings.enabled!==true)throw new Error('Brain is disabled in system settings.');const readiness=await this.healthMonitor.checkReadiness();if(!readiness.ready)throw new Error(`Brain cannot start: ${readiness.reason||'system not ready'}`);this.state.start();return this.state.getSnapshot();}
  async stop(reason='Manual stop'){this.state.stop(reason);return this.state.getSnapshot();}
  async pause(reason='Manual pause'){this.state.pause(reason);return this.state.getSnapshot();}
  async resume(){return this.start();}
  async processClosedM5Candle({symbol,candleId}={}) {
    if(!symbol||!candleId)throw new Error('Symbol and completed M5 candle ID are required.');const settings=await this.settingsProvider.getSettings();this.assertPaperMode(settings);
    if(settings.enabled!==true)return {status:'SKIPPED',reason:'BRAIN_DISABLED_IN_SETTINGS',mode:'PAPER'};
    if(this.state.status!=='RUNNING'||!this.state.enabled){const readiness=await this.healthMonitor.checkReadiness();if(!readiness.ready)return {status:'SKIPPED',reason:'SYSTEM_NOT_READY',details:readiness.reason,mode:'PAPER'};this.state.start();}
    if(settings.paused===true||settings.emergencyStop===true||this.state.paused)return {status:'SKIPPED',reason:'SAFETY_CONTROL_ACTIVE',mode:'PAPER'};
    if(this.cycleLocks.has(symbol))return {status:'SKIPPED',reason:'ANALYSIS_ALREADY_RUNNING',mode:'PAPER'};
    const task=this.runAnalysisCycle({symbol:String(symbol).toUpperCase(),candleId});this.cycleLocks.set(symbol,task);try{return await task;}catch(error){this.state.recordError(error);throw error;}finally{this.cycleLocks.delete(symbol);}
  }
  async runAnalysisCycle({symbol,candleId}) {
    if(this.state.hasProcessedCandle(symbol,'M5',candleId))return {status:'SKIPPED',reason:'M5_CANDLE_ALREADY_PROCESSED',mode:'PAPER'};
    const combined=await this.timeframeManager.loadCombinedHistory({symbol,candleId});if(!combined?.valid)return {status:'NO_CANDIDATE',reason:combined?.reason||'TIMEFRAME_HISTORY_INVALID',mode:'PAPER'};
    const history=combined.history,latest=combined.latest;
    const maxAge = { M5: 2 * 5 * 60 * 1000, M15: 2 * 15 * 60 * 1000 };
    for (const timeframe of ['M5','M15']) {
      const closeAt = Date.parse(latest[timeframe]?.closeTime || latest[timeframe]?.timestamp || '');
      if (!Number.isFinite(closeAt) || Date.now() - closeAt > maxAge[timeframe] || closeAt > Date.now()) {
        return { status:'NO_CANDIDATE', reason:`${timeframe}_DATA_STALE_OR_INVALID`, mode:'PAPER' };
      }
    }
    const [m5Features,m15Features]=await Promise.all([this.m5Engine.analyze({symbol,candles:history.M5}),this.m15Engine.analyze({symbol,candles:history.M15})]);
    const [m5Strategies,m15Strategies]=await Promise.all([this.strategyManager.evaluate({symbol,timeframe:'M5',candle:latest.M5,features:m5Features}),this.strategyManager.evaluate({symbol,timeframe:'M15',candle:latest.M15,features:m15Features})]);
    const m5Decision=this.decisionEngine.generate({symbol,timeframe:'M5',candleId:latest.M5.candleId||latest.M5.id,strategyResults:m5Strategies.results});
    const m15Decision=this.decisionEngine.generate({symbol,timeframe:'M15',candleId:latest.M15.candleId||latest.M15.id,strategyResults:m15Strategies.results});
    let riskResult=null;
    if(m5Decision.outcome==='CANDIDATE_PROPOSAL'&&m15Decision.outcome==='CANDIDATE_PROPOSAL') {
      const account=await this.accountProvider?.();const positions=await this.positionsProvider?.()||[];const controls=await this.controlsProvider?.();
      const proposal={symbol,direction:m5Decision.direction,tradePlan:m5Decision.tradePlan,status:'CANDIDATE',confidence:{M5:m5Decision.confidence,M15:m15Decision.confidence}};
      riskResult=await this.riskEngine.evaluate({candidate:proposal,positions,activeCandidates:[],account,marketData:history,controls,instrument:combined.instrument});
      if(!riskResult.allowed){m5Decision.outcome='NO_CANDIDATE';m15Decision.outcome='NO_CANDIDATE';m5Decision.rejectionReasons=[...(m5Decision.rejectionReasons||[]),...(riskResult.reasons||['RISK_GATE_REJECTED'])];m15Decision.rejectionReasons=[...(m15Decision.rejectionReasons||[]),...(riskResult.reasons||['RISK_GATE_REJECTED'])];}
    }
    const decision=await this.decisionCoordinator.coordinate({symbol,m5Decision,m15Decision,marketContext:{M5:{direction:m5Features.trend?.direction},M15:{direction:m15Features.trend?.direction}}});
    this.state.markCandleProcessed(symbol,'M5',candleId);this.state.markCandleProcessed(symbol,'M15',latest.M15.candleId||latest.M15.id);this.state.markPairProcessed?.(symbol,candleId,latest.M15.candleId||latest.M15.id);this.state.recordAnalysis();
    // A CANDIDATE is deliberately not passed to PaperTradingEngine. Only a separately
    // authorised APPROVED command may enter the virtual-position workflow.
    return {status:'COMPLETED',decision,riskResult,analysis:{M5:m5Features,M15:m15Features},mode:'PAPER',configVersion:decision.configVersion||'1.0',processedAt:new Date().toISOString()};
  }
  getStatus(){return this.state.getSnapshot();}
}
export default BrainEngine;

// ===============================================
// File: src/brain/brain.engine.js
// Purpose: Coordinate deterministic stored-data analysis and traceable decision persistence.
// ===============================================
import { environment } from '../config/environment.js';
import { confirmTimeframes } from '../timeframes/timeframe.confirmation.js';
export class BrainEngine {
  constructor({state,timeframeManager,m5Engine,m15Engine,strategyManager,decisionEngine,decisionCoordinator,riskEngine,paperTradingEngine=null,settingsProvider,healthMonitor,accountProvider=null,positionsProvider=null,controlsProvider=null,mode=environment.defaultMode,modeReadinessProvider=null}={}) {
    const required={state,timeframeManager,m5Engine,m15Engine,strategyManager,decisionEngine,decisionCoordinator,riskEngine,settingsProvider,healthMonitor};
    for(const [name,value] of Object.entries(required))if(!value)throw new Error(`BrainEngine requires dependency: ${name}`);
    const normalizedMode=String(mode).trim().toUpperCase();if(!['PAPER','DEMO','LIVE'].includes(normalizedMode))throw new Error('BrainEngine mode must be PAPER, DEMO or LIVE.');
    if(normalizedMode==='PAPER'&&!paperTradingEngine) { /* analysis pipeline is independent of virtual-position execution */ }
    Object.assign(this,{state,timeframeManager,m5Engine,m15Engine,strategyManager,decisionEngine,decisionCoordinator,riskEngine,paperTradingEngine,settingsProvider,healthMonitor,accountProvider,positionsProvider,controlsProvider,mode:normalizedMode,modeReadinessProvider});
    this.state.setMode?.(normalizedMode);this.cycleLocks=new Map();
  }
  assertRuntimeMode(settings){if(!settings||settings.mode!==this.mode)throw Object.assign(new Error(`Configured runtime mode mismatch: expected ${this.mode}.`),{code:'RUNTIME_MODE_MISMATCH',expectedMode:this.mode,actualMode:settings?.mode||null});}
  async getModeReadiness(){if(this.modeReadinessProvider)return this.modeReadinessProvider(this.mode);return this.mode==='PAPER'?{mode:this.mode,ready:true,reason:null}:{mode:this.mode,ready:false,reason:`${this.mode}_BROKER_READINESS_NOT_CONFIGURED`};}
  async start(){const settings=await this.settingsProvider.getSettings();this.assertRuntimeMode(settings);const modeReadiness=await this.getModeReadiness();this.state.setReadiness?.(modeReadiness);if(!modeReadiness?.ready)throw Object.assign(new Error(`Brain cannot start: ${modeReadiness?.reason||'MODE_NOT_READY'}`),{code:'MODE_NOT_READY',mode:this.mode});const readiness=await this.healthMonitor.checkReadiness();if(!readiness.ready)throw Object.assign(new Error(`Brain cannot start: ${(readiness.reasons||[]).join(',')||'SYSTEM_NOT_READY'}`),{code:'SYSTEM_NOT_READY',blockers:readiness.reasons||[]});if(settings.enabled!==true)return {...this.state.getSnapshot(),status:'STOPPED',reason:'BRAIN_DISABLED_IN_SETTINGS',mode:this.mode};this.state.setReadiness?.({ready:true,blockers:[]});this.state.start();return {...this.state.getSnapshot(),mode:this.mode,readiness};}
  async stop(reason='Manual stop'){this.state.stop(reason);return this.state.getSnapshot();}
  async pause(reason='Manual pause'){this.state.pause(reason);return this.state.getSnapshot();}
  async resume(){return this.start();}
  async processClosedM5Candle({symbol,candleId}={}) {
    if(!symbol||!candleId)throw new Error('Symbol and completed M5 candle ID are required.');const normalized=String(symbol).toUpperCase();
    if(this.cycleLocks.has(normalized))return {status:'SKIPPED',reason:'ANALYSIS_ALREADY_RUNNING',mode:this.mode};
    const task=this.runAnalysisCycle({symbol:normalized,candleId});this.cycleLocks.set(normalized,task);try{return await task;}catch(error){this.state.recordError(error);throw error;}finally{this.cycleLocks.delete(normalized);}
  }
  async runAnalysisCycle({symbol,candleId}) {
    const settings=await this.settingsProvider.getSettings();this.assertRuntimeMode(settings);
    const modeReadiness=await this.getModeReadiness();if(!modeReadiness?.ready)return {status:'NO_CANDIDATE',reason:modeReadiness.reason||'MODE_NOT_READY',mode:this.mode};
    const readiness=await this.healthMonitor.checkReadiness();if(!readiness.ready)return {status:'NO_CANDIDATE',reason:'SYSTEM_NOT_READY',details:readiness.reasons||[],mode:this.mode};
    if(settings.enabled!==true)return {status:'SKIPPED',reason:'BRAIN_DISABLED_IN_SETTINGS',mode:this.mode};
    if(settings.paused===true||settings.emergencyStop===true||this.state.paused)return {status:'SKIPPED',reason:'SAFETY_CONTROL_ACTIVE',mode:this.mode};
    if(this.state.hasProcessedCandle(symbol,'M5',candleId))return {status:'SKIPPED',reason:'M5_CANDLE_ALREADY_PROCESSED',mode:this.mode};
    const combined=await this.timeframeManager.loadCombinedHistory({symbol,candleId});
    if(!combined?.valid)return {status:'NO_CANDIDATE',reason:combined?.reason||'TIMEFRAME_HISTORY_INVALID',details:combined?.details||null,mode:this.mode};
    const {history,latest}=combined;
    const [m5Features,m15Features]=await Promise.all([this.m5Engine.analyze({symbol,candles:history.M5}),this.m15Engine.analyze({symbol,candles:history.M15})]);
    if(m5Features.status==='NO_CANDIDATE'||m15Features.status==='NO_CANDIDATE')return {status:'NO_CANDIDATE',reason:'TIMEFRAME_ANALYSIS_NOT_READY',details:{M5:m5Features.reason||null,M15:m15Features.reason||null},mode:this.mode};
    const [m5Strategies,m15Strategies]=await Promise.all([this.strategyManager.evaluate({symbol,timeframe:'M5',candle:latest.M5,candles:history.M5,features:m5Features}),this.strategyManager.evaluate({symbol,timeframe:'M15',candle:latest.M15,candles:history.M15,features:m15Features})]);
    const m5Decision=this.decisionEngine.generate({symbol,timeframe:'M5',candleId:latest.M5.candleId||latest.M5.id,strategyResults:m5Strategies.results});
    const m15Decision=this.decisionEngine.generate({symbol,timeframe:'M15',candleId:latest.M15.candleId||latest.M15.id,strategyResults:m15Strategies.results});
    const confirmation=confirmTimeframes({m5:{status:m5Decision.status==='PENDING_CONFIRMATION'?'SIGNAL':m5Decision.status,direction:m5Decision.direction,sourceTimestamp:m5Features.sourceTimestamp},m15:{status:m15Decision.status==='PENDING_CONFIRMATION'?'SIGNAL':m15Decision.status,direction:m15Decision.direction,sourceTimestamp:m15Features.sourceTimestamp}});
    let riskResult=null;
    if(m5Decision.outcome==='CANDIDATE_PROPOSAL'&&m15Decision.outcome==='CANDIDATE_PROPOSAL'&&confirmation.confirmed){
      const account=await this.accountProvider?.();const positions=await this.positionsProvider?.()||[];const controls=await this.controlsProvider?.();
      const proposal={symbol,direction:m5Decision.direction,tradePlan:m5Decision.tradePlan,status:'CANDIDATE',confidence:{M5:m5Decision.confidence,M15:m15Decision.confidence}};
      riskResult=await this.riskEngine.evaluate({candidate:proposal,positions,activeCandidates:[],account,marketData:history,controls,instrument:combined.instrument});
      if(!riskResult.allowed){m5Decision.outcome='NO_CANDIDATE';m15Decision.outcome='NO_CANDIDATE';m5Decision.rejectionReasons=[...(m5Decision.rejectionReasons||[]),...(riskResult.reasons||['RISK_GATE_REJECTED'])];m15Decision.rejectionReasons=[...(m15Decision.rejectionReasons||[]),...(riskResult.reasons||['RISK_GATE_REJECTED'])];}
    }
    const decision=await this.decisionCoordinator.coordinate({symbol,m5Decision,m15Decision,marketContext:{M5:{direction:m5Features.trend?.direction},M15:{direction:m15Features.trend?.direction}}});
    this.state.markCandleProcessed(symbol,'M5',candleId);this.state.markCandleProcessed(symbol,'M15',latest.M15.candleId||latest.M15.id);this.state.markPairProcessed?.(symbol,candleId,latest.M15.candleId||latest.M15.id);this.state.recordAnalysis();
    return {status:'COMPLETED',decision,riskResult,confirmation,analysis:{M5:m5Features,M15:m15Features},strategyResults:{M5:m5Strategies,M15:m15Strategies},mode:this.mode,configVersion:decision.configVersion||'1.0',processedAt:new Date().toISOString()};
  }
  getStatus(){return {...this.state.getSnapshot(),mode:this.mode};}
}
export default BrainEngine;

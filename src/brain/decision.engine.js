// ===============================================
// File: src/brain/decision.engine.js
// Purpose: Produce only evidence-complete, threshold-checked proposals.
// ===============================================
import { randomUUID } from 'node:crypto';
import { environment } from '../config/environment.js';

export class DecisionEngine {
  constructor({confidenceEngine,decisionConfig={},mode=environment.defaultMode}={}) { if(!confidenceEngine)throw new Error('Confidence engine is required.');this.confidenceEngine=confidenceEngine;this.config=decisionConfig;this.mode=String(mode).trim().toUpperCase();if(!['PAPER','DEMO','LIVE'].includes(this.mode))throw new Error('DecisionEngine mode must be PAPER, DEMO or LIVE.'); }
  generate(input={}) {
    const {symbol,timeframe,candleId,strategyResults=[]}=input;
    if(!symbol||!['M5','M15'].includes(timeframe)||!candleId||!Array.isArray(strategyResults))throw new Error('Valid symbol, M5/M15 timeframe, candle ID and strategy results are required.');
    const directional=strategyResults.filter(r=>r&&['SIGNAL','VALID'].includes(r.status)&&['BUY','SELL','BULLISH','BEARISH'].includes(r.direction));
    const directions=[...new Set(directional.map(r=>r.direction==='BULLISH'?'BUY':r.direction==='BEARISH'?'SELL':r.direction))];
    const createdAt=new Date().toISOString();
    if(directions.length!==1)return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:directions.length?'STRATEGY_DIRECTION_CONFLICT':'NO_VALID_DIRECTIONAL_SETUP',strategyResults});
    const evidence=directional.flatMap(r=>(Array.isArray(r.evidence)?r.evidence:[]).map(item=>({name:item.name||item.component||item.type,score:item.score})));
    let confidence;
    try{confidence=this.confidenceEngine.calculate(evidence);}catch(error){return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:error.code||'CONFIDENCE_EVIDENCE_INCOMPLETE',details:error.message,strategyResults});}
    const thresholds=this.config.thresholds||{};
    const scoreMap=Object.fromEntries(confidence.evidence.map(item=>[item.name,item.score]));
    const failed=Object.entries(thresholds).filter(([name,min])=>Number.isFinite(min)&&Number(scoreMap[name])<min).map(([name])=>`CONFIDENCE_BELOW_${name.toUpperCase()}_THRESHOLD`);
    if(confidence.score<Number(thresholds.overall??75))failed.push('OVERALL_CONFIDENCE_BELOW_THRESHOLD');
    if(failed.length)return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'CONFIDENCE_THRESHOLDS_NOT_MET',details:failed,strategyResults,confidence});
    const plans=directional.map(r=>r.tradePlan).filter(Boolean);
    if(!plans.length)return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'TRADE_PLAN_NOT_PRODUCED',strategyResults,confidence});
    const tradePlan=plans[0];
    if(!['entryPrice','stopLoss','takeProfit'].every(k=>Number.isFinite(Number(tradePlan[k]))))return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'TRADE_PLAN_INCOMPLETE',strategyResults,confidence});
    return {decisionId:randomUUID(),symbol,timeframe,candleId,mode:this.mode,executionMode:this.mode,direction:directions[0],status:'PENDING_CONFIRMATION',outcome:'CANDIDATE_PROPOSAL',confidence,tradePlan,strategyEvidence:directional,rejectionReasons:[],createdAt,configVersion:this.config.configVersion||'1.0'};
  }
  noCandidate({symbol,timeframe,candleId,createdAt,reason,details=null,strategyResults=[],confidence=null}) { return {decisionId:randomUUID(),symbol,timeframe,candleId,mode:this.mode,executionMode:this.mode,direction:'NONE',status:'NO_CANDIDATE',outcome:'ANALYSIS_ONLY',confidence,strategyEvidence:strategyResults,rejectionReasons:[reason],rejectionDetails:details,createdAt,configVersion:this.config.configVersion||'1.0'}; }
}
export default DecisionEngine;

// ===============================================
// File: src/brain/decision.engine.js
// Purpose: Produce deterministic BUY/SELL/HOLD/NO_CANDIDATE analysis outcomes.
// ===============================================
import { randomUUID } from 'node:crypto';
import { environment } from '../config/environment.js';
const directional = new Set(['BUY','SELL','BULLISH','BEARISH']);
const normalizeDirection = value => ({ BULLISH:'BUY', BEARISH:'SELL' })[String(value || '').toUpperCase()] || String(value || '').toUpperCase();
export class DecisionEngine {
  constructor({ confidenceEngine, decisionConfig = {}, mode = environment.defaultMode } = {}) { if (!confidenceEngine?.calculate) throw new Error('Confidence engine is required.'); this.confidenceEngine=confidenceEngine; this.config=decisionConfig; this.mode=String(mode).trim().toUpperCase(); if(!['PAPER','DEMO','LIVE'].includes(this.mode))throw new Error('DecisionEngine mode must be PAPER, DEMO or LIVE.'); }
  generate(input={}) {
    const {symbol,timeframe,candleId,strategyResults=[]}=input;
    if(!symbol||!['M5','M15'].includes(timeframe)||!candleId||!Array.isArray(strategyResults))throw new Error('Valid symbol, M5/M15 timeframe, candle ID and strategy results are required.');
    const createdAt=new Date().toISOString();
    const valid=strategyResults.filter(r=>r&&['SIGNAL','VALID'].includes(String(r.status).toUpperCase())&&directional.has(String(r.direction).toUpperCase()));
    const directions=[...new Set(valid.map(r=>normalizeDirection(r.direction)))];
    if(!valid.length) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:strategyResults.length?'NO_VALID_DIRECTIONAL_SETUP':'NO_ENABLED_STRATEGIES',strategyResults});
    if(directions.length!==1) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'STRATEGY_DIRECTION_CONFLICT',strategyResults});
    const evidence=valid.flatMap(r=>(Array.isArray(r.evidence)?r.evidence:[]).filter(x=>x&&typeof x.name==='string'&&Number.isFinite(x.score)).map(x=>({name:x.name,score:x.score})));
    let confidence; try { confidence=this.confidenceEngine.calculate(evidence); } catch(error) { return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:error.code||'CONFIDENCE_EVIDENCE_INCOMPLETE',details:{message:error.message,missing:error.missing||[]},strategyResults}); }
    const thresholds=this.config.thresholds||{}; const failed=Object.entries(thresholds).filter(([name,min])=>name!=='overall'&&Number.isFinite(min)&&confidence.evidence.find(x=>x.name===name)?.score<min).map(([name])=>`CONFIDENCE_BELOW_${name.toUpperCase()}_THRESHOLD`);
    if(confidence.score<Number(thresholds.overall??75))failed.push('OVERALL_CONFIDENCE_BELOW_THRESHOLD');
    if(failed.length)return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'CONFIDENCE_THRESHOLDS_NOT_MET',details:failed,strategyResults,confidence});
    const plans=valid.map(r=>r.tradePlan).filter(Boolean);
    if(!plans.length)return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'TRADE_PLAN_NOT_PRODUCED',strategyResults,confidence});
    const tradePlan=plans[0];
    if(!['entryPrice','stopLoss','takeProfit'].every(k=>Number.isFinite(Number(tradePlan[k]))&&Number(tradePlan[k])>0))return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'TRADE_PLAN_INCOMPLETE',strategyResults,confidence});
    return {decisionId:randomUUID(),symbol:String(symbol).toUpperCase(),timeframe,candleId,mode:this.mode,executionMode:this.mode,direction:directions[0],status:'PENDING_CONFIRMATION',outcome:'CANDIDATE_PROPOSAL',confidence,tradePlan,strategyEvidence:valid,rejectionReasons:[],createdAt,configVersion:this.config.configVersion||'1.0'};
  }
  noCandidate({symbol,timeframe,candleId,createdAt,reason,details=null,strategyResults=[],confidence=null}) {
    const neutral = reason === 'NO_VALID_DIRECTIONAL_SETUP' && strategyResults.length > 0;
    return {decisionId:randomUUID(),symbol:String(symbol).toUpperCase(),timeframe,candleId,mode:this.mode,executionMode:this.mode,direction:neutral?'HOLD':'NONE',status:neutral?'HOLD':'NO_CANDIDATE',outcome:neutral?'ANALYSIS_ONLY':'NO_CANDIDATE',confidence,strategyEvidence:strategyResults,rejectionReasons:[reason],rejectionDetails:details,createdAt,configVersion:this.config.configVersion||'1.0'};
  }
}
export default DecisionEngine;

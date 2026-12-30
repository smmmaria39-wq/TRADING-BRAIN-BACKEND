// ===============================================
// File: src/brain/decision.engine.js
// Purpose: Converts validated strategy evidence into a proposal or NO_CANDIDATE.
// ===============================================
import { randomUUID } from 'node:crypto';
export class DecisionEngine {
  constructor({confidenceEngine,decisionConfig={}}={}) { if(!confidenceEngine) throw new Error('Confidence engine is required.'); this.confidenceEngine=confidenceEngine; this.decisionConfig=decisionConfig; }
  generate(input={}) {
    const {symbol,timeframe,candleId,strategyResults}=input;
    if(!symbol||!timeframe||!candleId||!Array.isArray(strategyResults)) throw new Error('Decision requires symbol, timeframe, candle ID and strategy results.');
    const valid=strategyResults.filter(r=>r&&['VALID','SIGNAL'].includes(r.status)&&['BUY','SELL','NEUTRAL','BULLISH','BEARISH'].includes(r.direction)).map(r=>({...r,direction:r.direction==='BULLISH'?'BUY':r.direction==='BEARISH'?'SELL':r.direction,evidence:(Array.isArray(r.evidence)?r.evidence:[]).map(e=>({...e,name:e?.name||e?.type}))}));
    const directional=valid.filter(r=>r.direction!=='NEUTRAL'); const directions=[...new Set(directional.map(r=>r.direction))]; const createdAt=new Date().toISOString();
    if(!directional.length||directions.length!==1) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:directional.length?'STRATEGY_DIRECTION_CONFLICT':'NO_VALID_DIRECTIONAL_EVIDENCE',strategyResults});
    const selected=directional.filter(r=>r.direction===directions[0]); const evidence=selected.flatMap(r=>r.evidence);
    if(!evidence.length) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'INSUFFICIENT_EVIDENCE',strategyResults});
    if(evidence.some(e=>typeof e?.score!=='number'||!Number.isFinite(e.score))) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'EVIDENCE_SCORE_NOT_CONFIGURED',strategyResults});
    let confidence; try { confidence=this.confidenceEngine.calculate(evidence); } catch(error) { return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:`CONFIDENCE_VALIDATION_FAILED:${error.message}`,strategyResults}); }
    const minimum=this.decisionConfig.minimumConfidence;
    if(!Number.isFinite(minimum)||minimum<0||minimum>100) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'MINIMUM_CONFIDENCE_NOT_CONFIGURED',strategyResults});
    if(confidence.score<minimum) return this.noCandidate({symbol,timeframe,candleId,createdAt,reason:'CONFIDENCE_BELOW_CONFIGURED_MINIMUM',strategyResults});
    return {decisionId:randomUUID(),symbol,timeframe,candleId,direction:directions[0],status:'PENDING_CONFIRMATION',outcome:'CANDIDATE_PROPOSAL',confidence,strategyEvidence:selected,rejectionReasons:[],createdAt,calculationVersion:confidence.calculationVersion};
  }
  noCandidate({symbol,timeframe,candleId,createdAt,reason,strategyResults=[]}) { return {decisionId:randomUUID(),symbol,timeframe,candleId,direction:'NONE',status:'NO_CANDIDATE',outcome:'NO_CANDIDATE',confidence:null,strategyEvidence:strategyResults,rejectionReasons:[reason],createdAt}; }
}
export default DecisionEngine;

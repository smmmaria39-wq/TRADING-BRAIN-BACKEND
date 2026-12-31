// ===============================================
// File: src/brain/decision.coordinator.js
// Purpose: Enforce M5/M15 agreement, candidate validation and idempotent persistence.
// ===============================================
import {createHash} from 'node:crypto';
import { environment } from '../config/environment.js';
export class DecisionCoordinator {
  constructor({decisionsRepository,activeCandidateRepository=null,configVersion=null,minimumRewardRisk=1.5,mode=environment.defaultMode}={}) { if(!decisionsRepository?.saveDecision)throw new Error('Decision repository is required.');this.decisionsRepository=decisionsRepository;this.activeCandidateRepository=activeCandidateRepository||decisionsRepository;this.configVersion=configVersion||`${String(mode).trim().toUpperCase()}-1.0`;this.minimumRewardRisk=minimumRewardRisk;this.mode=String(mode).trim().toUpperCase();if(!['PAPER','DEMO','LIVE'].includes(this.mode))throw new Error('DecisionCoordinator mode must be PAPER, DEMO or LIVE.');this.inFlight=new Map(); }
  createStableDecisionId({symbol,m5CandleId,m15CandleId}) { return createHash('sha256').update([symbol,m5CandleId,m15CandleId,this.configVersion].join(':')).digest('hex'); }
  async coordinate({symbol,m5Decision,m15Decision,marketContext={}}={}) {
    if(!symbol||m5Decision?.timeframe!=='M5'||m15Decision?.timeframe!=='M15'||m5Decision.symbol!==symbol||m15Decision.symbol!==symbol||!m5Decision.candleId||!m15Decision.candleId)throw new Error('Matching M5/M15 decisions are required.');
    const decisionId=this.createStableDecisionId({symbol,m5CandleId:m5Decision.candleId,m15CandleId:m15Decision.candleId});
    if(this.inFlight.has(decisionId))return this.inFlight.get(decisionId);
    const task=this.process({symbol,m5Decision,m15Decision,decisionId,marketContext});this.inFlight.set(decisionId,task);
    try{return await task;}finally{this.inFlight.delete(decisionId);}
  }
  async process({symbol,m5Decision,m15Decision,decisionId,marketContext}) {
    const existing=await this.decisionsRepository.getDecision?.(symbol,decisionId);if(existing)return existing;
    const reasons=[];
    if(m5Decision.outcome!=='CANDIDATE_PROPOSAL'||m15Decision.outcome!=='CANDIDATE_PROPOSAL')reasons.push('TIMEFRAME_SETUP_NOT_VALIDATED');
    if(m5Decision.direction!==m15Decision.direction||!['BUY','SELL'].includes(m5Decision.direction))reasons.push('TIMEFRAME_DIRECTION_DISAGREEMENT');
    if(marketContext.M5?.direction&&marketContext.M15?.direction&&marketContext.M5.direction!==marketContext.M15.direction)reasons.push('MARKET_CONTEXT_TIMEFRAME_CONFLICT');
    const plan=m5Decision.tradePlan;
    if(!plan||!['entryPrice','stopLoss','takeProfit'].every(k=>Number.isFinite(Number(plan[k]))))reasons.push('TRADE_PLAN_INCOMPLETE');
    else {const risk=Math.abs(Number(plan.entryPrice)-Number(plan.stopLoss));const reward=Math.abs(Number(plan.takeProfit)-Number(plan.entryPrice));if(risk<=0||reward/risk<this.minimumRewardRisk)reasons.push('REWARD_RISK_BELOW_MINIMUM');}
    const m5Score=Number(m5Decision.confidence?.score),m15Score=Number(m15Decision.confidence?.score);
    if(!Number.isFinite(m5Score)||!Number.isFinite(m15Score))reasons.push('CONFIDENCE_MISSING');
    if(reasons.length) return this.persistNoCandidate({symbol,decisionId,m5Decision,m15Decision,reasons});
    const decision={decisionId,symbol,direction:m5Decision.direction,status:'CANDIDATE',outcome:'CANDIDATE',active:true,timeframeAgreement:true,timeframes:{M5:{direction:m5Decision.direction,candleId:m5Decision.candleId,confidence:m5Decision.confidence},M15:{direction:m15Decision.direction,candleId:m15Decision.candleId,confidence:m15Decision.confidence}},tradePlan:plan,confidence:{M5:m5Decision.confidence,M15:m15Decision.confidence,overall:Math.min(m5Score,m15Score)},strategyEvidence:{M5:m5Decision.strategyEvidence,M15:m15Decision.strategyEvidence},configVersion:this.configVersion,executionMode:this.mode,mode:this.mode,createdAt:new Date().toISOString(),rejectionReasons:[]};
    const active=await this.activeCandidateRepository?.getActiveCandidate?.(symbol);if(active?.active===true)return this.persistNoCandidate({symbol,decisionId,m5Decision,m15Decision,reasons:['ACTIVE_CANDIDATE_ALREADY_EXISTS']});
    try{return await this.decisionsRepository.saveDecision(decision);}catch(error){if(error.code==='ACTIVE_CANDIDATE_EXISTS')return this.persistNoCandidate({symbol,decisionId,m5Decision,m15Decision,reasons:['ACTIVE_CANDIDATE_ALREADY_EXISTS']});throw error;}
  }
  async persistNoCandidate({symbol,decisionId,m5Decision,m15Decision,reasons}) {
    const record={decisionId,symbol,direction:'NONE',status:'NO_CANDIDATE',outcome:'ANALYSIS_ONLY',timeframeAgreement:false,timeframes:{M5:{direction:m5Decision.direction,candleId:m5Decision.candleId},M15:{direction:m15Decision.direction,candleId:m15Decision.candleId}},confidence:{M5:m5Decision.confidence||null,M15:m15Decision.confidence||null},strategyEvidence:{M5:m5Decision.strategyEvidence||[],M15:m15Decision.strategyEvidence||[]},configVersion:this.configVersion,executionMode:this.mode,mode:this.mode,rejectionReasons:reasons,createdAt:new Date().toISOString()};
    return this.decisionsRepository.saveDecision(record);
  }
}
export default DecisionCoordinator;

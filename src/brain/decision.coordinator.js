// ===============================================
// File: src/brain/decision.coordinator.js
// Purpose: Combines M5/M15 decisions, enforces agreement,
//          candidate uniqueness and stable decision IDs
// ===============================================

import { createHash } from 'node:crypto';

export class DecisionCoordinator {
 constructor({
  decisionsRepository,
  activeCandidateRepository = null
 } = {}) {
  this.decisionsRepository = decisionsRepository;
  this.activeCandidateRepository = activeCandidateRepository;
  
  this.inFlight = new Map();
 }
 
 createStableDecisionId({
  symbol,
  m5CandleId,
  m15CandleId
 }) {
  const source = [
   symbol,
   m5CandleId,
   m15CandleId
  ].join(':');
  
  return createHash('sha256')
   .update(source)
   .digest('hex');
 }
 
 async coordinate({ symbol, m5Decision, m15Decision }) {
  if (!symbol || !m5Decision || !m15Decision) {
   throw new Error(
    'Symbol, M5 decision and M15 decision are required.'
   );
  }
  
  if (
   m5Decision.timeframe !== 'M5' ||
   m15Decision.timeframe !== 'M15'
  ) {
   throw new Error('Invalid timeframe decision inputs.');
  }
  
  if (
   m5Decision.symbol !== symbol ||
   m15Decision.symbol !== symbol
  ) {
   throw new Error('Decision symbols do not match.');
  }
  
  if (
   !m5Decision.candleId ||
   !m15Decision.candleId
  ) {
   throw new Error('Completed candle IDs are required.');
  }
  
  const decisionId = this.createStableDecisionId({
   symbol,
   m5CandleId: m5Decision.candleId,
   m15CandleId: m15Decision.candleId
  });
  
  const existingInFlight = this.inFlight.get(decisionId);
  
  if (existingInFlight) {
   return existingInFlight;
  }
  
  const operation = this.processDecision({
   symbol,
   m5Decision,
   m15Decision,
   decisionId
  });
  
  this.inFlight.set(decisionId, operation);
  
  try {
   return await operation;
  } finally {
   this.inFlight.delete(decisionId);
  }
 }
 
 async processDecision({
  symbol,
  m5Decision,
  m15Decision,
  decisionId
 }) {
  if (
   m5Decision.status !== 'CANDIDATE' ||
   m15Decision.status !== 'CANDIDATE'
  ) {
   return this.persistNoCandidate({
    symbol,
    decisionId,
    m5Decision,
    m15Decision,
    reason: 'TIMEFRAME_DID_NOT_PRODUCE_CANDIDATE'
   });
  }
  
  if ((m5Decision.outcome && m5Decision.outcome !== 'CANDIDATE_PROPOSAL') ||
      (m15Decision.outcome && m15Decision.outcome !== 'CANDIDATE_PROPOSAL')) {
   return this.persistNoCandidate({ symbol, decisionId, m5Decision, m15Decision, reason: 'INVALID_PROPOSAL_STATE' });
  }

  if (m5Decision.direction !== m15Decision.direction) {
   return this.persistNoCandidate({
    symbol,
    decisionId,
    m5Decision,
    m15Decision,
    reason: 'TIMEFRAME_DIRECTION_DISAGREEMENT'
   });
  }
  
  if (
   m5Decision.direction !== 'BUY' &&
   m5Decision.direction !== 'SELL'
  ) {
   return this.persistNoCandidate({
    symbol,
    decisionId,
    m5Decision,
    m15Decision,
    reason: 'INVALID_DIRECTION'
   });
  }
  
  if (this.decisionsRepository?.getDecision) {
   const alreadyRecorded = await this.decisionsRepository.getDecision(symbol, decisionId);
   if (alreadyRecorded) return alreadyRecorded;
  }

  if (this.activeCandidateRepository) {
   const existing =
    await this.activeCandidateRepository.getActiveCandidate(
     symbol
    );
   
   if (existing) {
    return this.persistNoCandidate({
     symbol,
     decisionId,
     m5Decision,
     m15Decision,
     reason: 'ACTIVE_CANDIDATE_ALREADY_EXISTS'
    });
   }
  }
  
  const decision = {
   decisionId,
   symbol,
   direction: m5Decision.direction,
   status: 'CANDIDATE',
   outcome: 'CANDIDATE',
   timeframeAgreement: true,
   timeframes: {
    M5: {
     direction: m5Decision.direction,
     candleId: m5Decision.candleId,
     confidence: m5Decision.confidence
    },
    M15: {
     direction: m15Decision.direction,
     candleId: m15Decision.candleId,
     confidence: m15Decision.confidence
    }
   },
   strategyEvidence: {
    M5: m5Decision.strategyEvidence,
    M15: m15Decision.strategyEvidence
   },
   confidence: {
    M5: m5Decision.confidence,
    M15: m15Decision.confidence
   },
   rejectionReasons: [],
   createdAt: new Date().toISOString()
  };
  
  if (this.decisionsRepository) {
   if (
    typeof this.decisionsRepository.saveDecision !== 'function'
   ) {
    throw new Error(
     'Decisions repository must implement saveDecision().'
    );
   }
   
   await this.decisionsRepository.saveDecision(decision);
  }
  
  return decision;
 }
 
 async persistNoCandidate({
  symbol,
  decisionId,
  m5Decision,
  m15Decision,
  reason
 }) {
  const decision = {
   decisionId,
   symbol,
   direction: 'NONE',
   status: 'NO_CANDIDATE',
   outcome: 'NO_CANDIDATE',
   timeframeAgreement: false,
   timeframes: {
    M5: {
     direction: m5Decision.direction,
     candleId: m5Decision.candleId
    },
    M15: {
     direction: m15Decision.direction,
     candleId: m15Decision.candleId
    }
   },
   strategyEvidence: {
    M5: m5Decision.strategyEvidence ?? [],
    M15: m15Decision.strategyEvidence ?? []
   },
   confidence: {
    M5: m5Decision.confidence ?? null,
    M15: m15Decision.confidence ?? null
   },
   rejectionReasons: [reason],
   createdAt: new Date().toISOString()
  };
  
  if (this.decisionsRepository) {
   if (
    typeof this.decisionsRepository.saveDecision !== 'function'
   ) {
    throw new Error(
     'Decisions repository must implement saveDecision().'
    );
   }
   
   await this.decisionsRepository.saveDecision(decision);
  }
  
  return decision;
 }
}

export default DecisionCoordinator;
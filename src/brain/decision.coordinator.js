// ===============================================
// File: src/brain/decision.coordinator.js
// Purpose: Validate, deduplicate and persist confirmed M5/M15 decision outcomes.
// ===============================================
import { createHash } from 'node:crypto';
import { environment } from '../config/environment.js';
import { getEnabledInstruments } from '../config/instruments.js';
import { DECISION_DIRECTION, DECISION_STATUS, DECISION_OUTCOME } from '../constants/decisions.js';

const toMillis = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : NaN;
};
const validPlan = plan => Boolean(plan && ['entryPrice', 'stopLoss', 'takeProfit'].every(key => Number.isFinite(Number(plan[key])) && Number(plan[key]) > 0));
const confidenceScore = value => {
  const score = Number(value?.score ?? value);
  return Number.isFinite(score) && score >= 0 && score <= 100 ? score : NaN;
};

export class DecisionCoordinator {
  constructor({ decisionsRepository, activeCandidateRepository = null, configVersion = null, minimumRewardRisk = 1.5, maxDecisionAgeMs = 15 * 60 * 1000, decisionTtlMs = 5 * 60 * 1000, clock = () => Date.now(), mode = environment.defaultMode } = {}) {
    if (decisionsRepository && typeof decisionsRepository.saveDecision !== 'function') throw new Error('Decision repository must expose saveDecision().');
    this.decisionsRepository = decisionsRepository || { saveDecision: async value => value };
    this.activeCandidateRepository = activeCandidateRepository || this.decisionsRepository;
    this.configVersion = configVersion || `${String(mode).trim().toUpperCase()}-1.0`;
    this.minimumRewardRisk = minimumRewardRisk;
    this.maxDecisionAgeMs = maxDecisionAgeMs;
    this.decisionTtlMs = decisionTtlMs;
    this.clock = clock;
    this.mode = String(mode).trim().toUpperCase();
    if (!['PAPER', 'DEMO', 'LIVE'].includes(this.mode)) throw new Error('DecisionCoordinator mode must be PAPER, DEMO or LIVE.');
    if (![minimumRewardRisk, maxDecisionAgeMs, decisionTtlMs].every(Number.isFinite) || minimumRewardRisk <= 0 || maxDecisionAgeMs <= 0 || decisionTtlMs <= 0) throw new Error('Decision freshness and reward/risk configuration must be positive.');
    this.inFlight = new Map();
  }

  createStableDecisionId({ symbol, m5CandleId, m15CandleId }) {
    return createHash('sha256').update([String(symbol).trim().toUpperCase(), m5CandleId, m15CandleId, this.configVersion, this.mode].join(':')).digest('hex');
  }

  async coordinate({ symbol, m5Decision, m15Decision, marketContext = {} } = {}) {
    const normalizedSymbol = String(symbol || '').trim().toUpperCase();
    if (!getEnabledInstruments().includes(normalizedSymbol)) throw new Error('Unsupported decision symbol.');
    if (m5Decision?.timeframe !== 'M5' || m15Decision?.timeframe !== 'M15') throw new Error('Invalid timeframe labels: matching M5 and M15 decisions are required.');
    if (String(m5Decision.symbol || '').toUpperCase() !== normalizedSymbol || String(m15Decision.symbol || '').toUpperCase() !== normalizedSymbol) throw new Error('Decision symbols do not match.');
    if (typeof m5Decision.candleId !== 'string' || !m5Decision.candleId.trim() || typeof m15Decision.candleId !== 'string' || !m15Decision.candleId.trim()) throw new Error('Both timeframe candle IDs are required.');

    const decisionId = this.createStableDecisionId({ symbol: normalizedSymbol, m5CandleId: m5Decision.candleId, m15CandleId: m15Decision.candleId });
    if (this.inFlight.has(decisionId)) return this.inFlight.get(decisionId);
    const task = this.process({ symbol: normalizedSymbol, m5Decision, m15Decision, decisionId, marketContext });
    this.inFlight.set(decisionId, task);
    try { return await task; } finally { this.inFlight.delete(decisionId); }
  }

  async process({ symbol, m5Decision, m15Decision, decisionId, marketContext }) {
    const existing = await this.decisionsRepository.getDecision?.(symbol, decisionId);
    if (existing) return existing;

    const now = this.clock();
    const reasons = [];
    const m5Direction = m5Decision.direction;
    const m15Direction = m15Decision.direction;
    const m5Time = toMillis(m5Decision.sourceTimestamp ?? m5Decision.createdAt);
    const m15Time = toMillis(m15Decision.sourceTimestamp ?? m15Decision.createdAt);
    for (const [label, value] of [['M5', m5Time], ['M15', m15Time]]) {
      if (Number.isFinite(value) && value > now + 30_000) reasons.push(`${label}_SOURCE_TIMESTAMP_IN_FUTURE`);
      else if (Number.isFinite(value) && now - value > this.maxDecisionAgeMs) reasons.push(`${label}_DATA_STALE`);
    }
    if (m5Decision.expiresAt && toMillis(m5Decision.expiresAt) <= now) reasons.push('M5_DECISION_EXPIRED');
    if (m15Decision.expiresAt && toMillis(m15Decision.expiresAt) <= now) reasons.push('M15_DECISION_EXPIRED');
    const acceptedSetup = d => d?.outcome === DECISION_OUTCOME.CANDIDATE_PROPOSAL || d?.status === 'CANDIDATE';
    if (!acceptedSetup(m5Decision) || !acceptedSetup(m15Decision)) {
      reasons.push(...(m5Decision.rejectionReasons || []), ...(m15Decision.rejectionReasons || []), 'TIMEFRAME_SETUP_NOT_VALIDATED');
    }
    if (m5Direction !== m15Direction || !['BUY', 'SELL'].includes(m5Direction)) reasons.push('TIMEFRAME_DIRECTION_DISAGREEMENT');
    if (marketContext.M5?.direction && marketContext.M15?.direction && marketContext.M5.direction !== marketContext.M15.direction) reasons.push('MARKET_CONTEXT_TIMEFRAME_CONFLICT');

    const plan = m5Decision.tradePlan;
    if (plan && !validPlan(plan)) reasons.push('TRADE_PLAN_INCOMPLETE');
    else if (validPlan(plan)) {
      const entry = Number(plan.entryPrice), stop = Number(plan.stopLoss), target = Number(plan.takeProfit);
      const risk = Math.abs(entry - stop), reward = Math.abs(target - entry);
      if (risk <= 0 || reward <= 0) reasons.push('TRADE_PLAN_GEOMETRY_INVALID');
      else if (reward / risk < this.minimumRewardRisk) reasons.push('REWARD_RISK_BELOW_MINIMUM');
      if ((m5Direction === 'BUY' && !(stop < entry && target > entry)) || (m5Direction === 'SELL' && !(stop > entry && target < entry))) reasons.push('TRADE_PLAN_DIRECTION_MISMATCH');
      }
    const m5Score = confidenceScore(m5Decision.confidence);
    const m15Score = confidenceScore(m15Decision.confidence);
    if (!Number.isFinite(m5Score) || !Number.isFinite(m15Score)) reasons.push('CONFIDENCE_MISSING_OR_INVALID');
    if (reasons.length) return this.persistNoCandidate({ symbol, decisionId, m5Decision, m15Decision, reasons: [...new Set(reasons)] });

    const createdAt = new Date(now).toISOString();
    const decision = {
      decisionId, symbol, direction: m5Direction,
      status: DECISION_STATUS.CANDIDATE, outcome: DECISION_OUTCOME.CANDIDATE,
      active: true, timeframeAgreement: true,
      timeframes: {
        M5: { direction: m5Direction, candleId: m5Decision.candleId, sourceTimestamp: m5Decision.sourceTimestamp || null, confidence: m5Decision.confidence },
        M15: { direction: m15Direction, candleId: m15Decision.candleId, sourceTimestamp: m15Decision.sourceTimestamp || null, confidence: m15Decision.confidence }
      },
      ...(validPlan(plan) ? { tradePlan: plan } : {}),
      confidence: { M5: m5Decision.confidence, M15: m15Decision.confidence, overall: Math.min(m5Score, m15Score) },
      strategyEvidence: { M5: m5Decision.strategyEvidence || [], M15: m15Decision.strategyEvidence || [] },
      configVersion: this.configVersion, executionMode: this.mode, mode: this.mode,
      createdAt, sourceTimestamp: Number.isFinite(Math.min(m5Time, m15Time)) ? new Date(Math.min(m5Time, m15Time)).toISOString() : createdAt,
      expiresAt: new Date(now + this.decisionTtlMs).toISOString(), rejectionReasons: []
    };
    const active = await this.activeCandidateRepository?.getActiveCandidate?.(symbol, this.mode);
    if (active?.active === true && active.decisionId !== decisionId) return this.persistNoCandidate({ symbol, decisionId, m5Decision, m15Decision, reasons: ['ACTIVE_CANDIDATE_ALREADY_EXISTS'] });
    try { await this.decisionsRepository.saveDecision(decision); return decision; }
    catch (error) {
      if (error.code === 'ACTIVE_CANDIDATE_EXISTS') return this.persistNoCandidate({ symbol, decisionId, m5Decision, m15Decision, reasons: ['ACTIVE_CANDIDATE_ALREADY_EXISTS'] });
      throw error;
    }
  }

  async persistNoCandidate({ symbol, decisionId, m5Decision, m15Decision, reasons }) {
    const now = this.clock();
    const hold = reasons.length === 1 && reasons[0] === 'NO_VALID_DIRECTIONAL_SETUP';
    const record = {
      decisionId, symbol,
      direction: hold ? DECISION_DIRECTION.HOLD : DECISION_DIRECTION.NONE,
      status: hold ? DECISION_STATUS.HOLD : DECISION_STATUS.NO_CANDIDATE,
      outcome: hold ? DECISION_OUTCOME.HOLD : DECISION_OUTCOME.NO_CANDIDATE,
      timeframeAgreement: false,
      timeframes: {
        M5: { direction: m5Decision.direction ?? null, candleId: m5Decision.candleId ?? null, sourceTimestamp: m5Decision.sourceTimestamp ?? null },
        M15: { direction: m15Decision.direction ?? null, candleId: m15Decision.candleId ?? null, sourceTimestamp: m15Decision.sourceTimestamp ?? null }
      },
      confidence: { M5: m5Decision.confidence ?? null, M15: m15Decision.confidence ?? null },
      strategyEvidence: { M5: m5Decision.strategyEvidence || [], M15: m15Decision.strategyEvidence || [] },
      configVersion: this.configVersion, executionMode: this.mode, mode: this.mode,
      sourceTimestamp: null, expiresAt: new Date(now + this.decisionTtlMs).toISOString(),
      rejectionReasons: [...new Set(reasons)], createdAt: new Date(now).toISOString()
    };
    return this.decisionsRepository.saveDecision(record);
  }
}

export default DecisionCoordinator;

// ===============================================
// File: src/brain/decision.engine.js
// Purpose: Produce validated, deterministic BUY/SELL/HOLD/NO_CANDIDATE outcomes.
// ===============================================
import { createHash } from 'node:crypto';
import { environment } from '../config/environment.js';
import { getEnabledInstruments } from '../config/instruments.js';
import { DECISION_DIRECTION, DECISION_STATUS, DECISION_OUTCOME } from '../constants/decisions.js';

const DIRECTIONS = new Set(['BUY', 'SELL', 'BULLISH', 'BEARISH']);
const normalizeDirection = value => ({ BULLISH: 'BUY', BEARISH: 'SELL' })[String(value || '').toUpperCase()] || String(value || '').toUpperCase();
const timestamp = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : NaN;
};
const validPlan = plan => Boolean(plan && ['entryPrice', 'stopLoss', 'takeProfit'].every(key => Number.isFinite(Number(plan[key])) && Number(plan[key]) > 0));

export class DecisionEngine {
  constructor({ confidenceEngine, decisionConfig = {}, mode = environment.defaultMode, clock = () => Date.now() } = {}) {
    if (!confidenceEngine?.calculate) throw new Error('Confidence engine is required.');
    this.confidenceEngine = confidenceEngine;
    this.config = decisionConfig;
    this.mode = String(mode).trim().toUpperCase();
    this.clock = clock;
    if (!['PAPER', 'DEMO', 'LIVE'].includes(this.mode)) throw new Error('DecisionEngine mode must be PAPER, DEMO or LIVE.');
  }

  generate(input = {}) {
    const symbol = String(input.symbol || '').trim().toUpperCase();
    const { timeframe, candleId } = input;
    const strategyResults = input.strategyResults ?? [];
    const now = this.clock();
    const createdAt = new Date(now).toISOString();
    const sourceTimestamp = timestamp(input.sourceTimestamp ?? input.marketTimestamp ?? input.candleTimestamp);
    const maxAgeMs = Number(this.config.maxDecisionAgeMs ?? 15 * 60 * 1000);
    const errors = [];

    if (!getEnabledInstruments().includes(symbol)) errors.push('UNSUPPORTED_SYMBOL');
    if (!['M5', 'M15'].includes(timeframe)) errors.push('INVALID_TIMEFRAME');
    if (typeof candleId !== 'string' || !candleId.trim()) errors.push('CANDLE_ID_REQUIRED');
    if (!Array.isArray(strategyResults)) errors.push('STRATEGY_RESULTS_INVALID');
    // BrainEngine calls this only after TimeframeManager has validated completed, fresh candles.
    // Direct callers may provide a source timestamp for an additional independent freshness check.
    if (Number.isFinite(sourceTimestamp)) {
      if (sourceTimestamp > now + Number(this.config.maxClockSkewMs ?? 30_000)) errors.push('SOURCE_TIMESTAMP_IN_FUTURE');
      if (now - sourceTimestamp > maxAgeMs) errors.push('SOURCE_DATA_STALE');
    }
    if (errors.length) return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: 'DECISION_INPUT_INVALID', details: errors, strategyResults: Array.isArray(strategyResults) ? strategyResults : [] });

    const valid = strategyResults.filter(result => result && ['SIGNAL', 'VALID'].includes(String(result.status).toUpperCase()) && DIRECTIONS.has(String(result.direction || '').toUpperCase()));
    const directions = [...new Set(valid.map(result => normalizeDirection(result.direction)))];
    if (!valid.length) return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: strategyResults.length ? 'NO_VALID_DIRECTIONAL_SETUP' : 'NO_ENABLED_STRATEGIES', strategyResults });
    if (directions.length !== 1) return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'STRATEGY_DIRECTION_CONFLICT', strategyResults });

    const evidence = valid.flatMap(result => (Array.isArray(result.evidence) ? result.evidence : [])
      .filter(item => item && typeof item.name === 'string' && Number.isFinite(item.score))
      .map(item => ({ name: item.name, score: item.score })));
    let confidence;
    try { confidence = this.confidenceEngine.calculate(evidence); }
    catch (error) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: error.code || 'CONFIDENCE_EVIDENCE_INCOMPLETE', details: { message: error.message, missing: error.missing || [] }, strategyResults });
    }
    if (!confidence || !Number.isFinite(Number(confidence.score)) || Number(confidence.score) < 0 || Number(confidence.score) > 100) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'CONFIDENCE_RESULT_INVALID', strategyResults });
    }

    const thresholds = this.config.thresholds || {};
    const failed = Object.entries(thresholds)
      .filter(([name, minimum]) => {
        if (name === 'overall' || !Number.isFinite(minimum)) return false;
        const component = confidence.evidence?.find(item => item.name === name);
        return !component || !Number.isFinite(Number(component.score)) || Number(component.score) < minimum;
      })
      .map(([name]) => `CONFIDENCE_BELOW_${name.toUpperCase()}_THRESHOLD`);
    if (Number(confidence.score) < Number(thresholds.overall ?? 75)) failed.push('OVERALL_CONFIDENCE_BELOW_THRESHOLD');
    if (failed.length) return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'CONFIDENCE_THRESHOLDS_NOT_MET', details: failed, strategyResults, confidence });

    const plans = valid.map(result => result.tradePlan).filter(Boolean);
    if (!plans.length) return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'TRADE_PLAN_NOT_PRODUCED', strategyResults, confidence });
    const tradePlan = plans[0];
    if (!validPlan(tradePlan)) return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'TRADE_PLAN_INCOMPLETE', strategyResults, confidence });
    const risk = Math.abs(Number(tradePlan.entryPrice) - Number(tradePlan.stopLoss));
    const reward = Math.abs(Number(tradePlan.takeProfit) - Number(tradePlan.entryPrice));
    if (risk <= 0 || reward <= 0) return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'TRADE_PLAN_GEOMETRY_INVALID', strategyResults, confidence });
    const direction = directions[0];
    if ((direction === 'BUY' && !(Number(tradePlan.stopLoss) < Number(tradePlan.entryPrice) && Number(tradePlan.takeProfit) > Number(tradePlan.entryPrice))) ||
        (direction === 'SELL' && !(Number(tradePlan.stopLoss) > Number(tradePlan.entryPrice) && Number(tradePlan.takeProfit) < Number(tradePlan.entryPrice)))) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null, reason: 'TRADE_PLAN_DIRECTION_MISMATCH', strategyResults, confidence });
    }

    const identity = createHash('sha256').update([symbol, timeframe, candleId, this.config.configVersion || '1.0', this.mode].join(':')).digest('hex');
    return {
      decisionId: identity, symbol, timeframe, candleId,
      decision: direction,
      mode: this.mode, executionMode: this.mode,
      direction, status: DECISION_STATUS.PENDING_CONFIRMATION,
      outcome: DECISION_OUTCOME.CANDIDATE_PROPOSAL,
      confidence, tradePlan, strategyEvidence: valid,
      sourceTimestamp: Number.isFinite(sourceTimestamp) ? new Date(sourceTimestamp).toISOString() : null,
      createdAt, expiresAt: new Date(now + Number(this.config.decisionTtlMs ?? 5 * 60 * 1000)).toISOString(),
      rejectionReasons: [], configVersion: this.config.configVersion || '1.0'
    };
  }

  noCandidate({ symbol, timeframe, candleId, createdAt, sourceTimestamp = null, reason, details = null, strategyResults = [], confidence = null }) {
    const neutral = reason === 'NO_VALID_DIRECTIONAL_SETUP' && strategyResults.length > 0;
    return {
      decisionId: createHash('sha256').update([symbol, timeframe, candleId, reason, this.config.configVersion || '1.0', this.mode].join(':')).digest('hex'),
      symbol: String(symbol || '').toUpperCase(), timeframe, candleId,
      mode: this.mode, executionMode: this.mode,
      direction: neutral ? DECISION_DIRECTION.HOLD : DECISION_DIRECTION.NONE,
      decision: 'NO_TRADE',
      status: neutral ? DECISION_STATUS.HOLD : DECISION_STATUS.NO_CANDIDATE,
      outcome: neutral ? DECISION_OUTCOME.HOLD : DECISION_OUTCOME.NO_CANDIDATE,
      confidence, strategyEvidence: strategyResults,
      sourceTimestamp, createdAt, expiresAt: new Date(this.clock() + Number(this.config.decisionTtlMs ?? 5 * 60 * 1000)).toISOString(),
      rejectionReasons: [reason], rejectionDetails: details,
      configVersion: this.config.configVersion || '1.0'
    };
  }
}

export default DecisionEngine;

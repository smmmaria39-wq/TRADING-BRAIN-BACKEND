// ===============================================
// File: src/brain/decision.engine.js
// Purpose: Converts validated strategy evidence into a proposal or NO_CANDIDATE.
// ===============================================
import { randomUUID } from 'node:crypto';

const DIRECTIONS = new Set(['BUY', 'SELL', 'NEUTRAL', 'BULLISH', 'BEARISH']);

function normalizeDirection(direction) {
  if (direction === 'BULLISH') return 'BUY';
  if (direction === 'BEARISH') return 'SELL';
  return direction;
}

function validTradePlan(source) {
  const plan = source?.tradePlan && typeof source.tradePlan === 'object'
    ? source.tradePlan
    : source;
  const entryPrice = Number(plan?.entryPrice);
  const stopLoss = Number(plan?.stopLoss);
  const takeProfit = Number(plan?.takeProfit);
  if (![entryPrice, stopLoss, takeProfit].every(Number.isFinite)) return null;
  if (entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0) return null;
  return {
    entryPrice,
    stopLoss,
    takeProfit,
    ...(Number.isFinite(Number(plan.riskRewardRatio))
      ? { riskRewardRatio: Number(plan.riskRewardRatio) }
      : {}),
    ...(plan.planId ? { planId: String(plan.planId) } : {}),
    ...(plan.method ? { method: String(plan.method) } : {})
  };
}

export class DecisionEngine {
  constructor({ confidenceEngine, decisionConfig = {} } = {}) {
    if (!confidenceEngine) throw new Error('Confidence engine is required.');
    this.confidenceEngine = confidenceEngine;
    this.decisionConfig = decisionConfig;
  }

  generate(input = {}) {
    const { symbol, timeframe, candleId, strategyResults } = input;
    if (!symbol || !timeframe || !candleId || !Array.isArray(strategyResults)) {
      throw new Error('Decision requires symbol, timeframe, candle ID and strategy results.');
    }

    const valid = strategyResults
      .filter(result => result && ['VALID', 'SIGNAL'].includes(result.status) &&
        DIRECTIONS.has(result.direction))
      .map(result => ({
        ...result,
        direction: normalizeDirection(result.direction),
        evidence: (Array.isArray(result.evidence) ? result.evidence : []).map(item => ({
          ...item,
          name: item?.name || item?.type
        }))
      }));

    const directional = valid.filter(result => result.direction !== 'NEUTRAL');
    const directions = [...new Set(directional.map(result => result.direction))];
    const createdAt = new Date().toISOString();

    if (!directional.length || directions.length !== 1) {
      return this.noCandidate({
        symbol, timeframe, candleId, createdAt,
        reason: directional.length ? 'STRATEGY_DIRECTION_CONFLICT' : 'NO_VALID_DIRECTIONAL_EVIDENCE',
        strategyResults
      });
    }

    const selected = directional.filter(result => result.direction === directions[0]);
    const evidence = selected.flatMap(result => result.evidence);
    if (!evidence.length) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: 'INSUFFICIENT_EVIDENCE', strategyResults });
    }
    if (evidence.some(item => typeof item?.score !== 'number' || !Number.isFinite(item.score))) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: 'EVIDENCE_SCORE_NOT_CONFIGURED', strategyResults });
    }

    let confidence;
    try {
      confidence = this.confidenceEngine.calculate(evidence);
    } catch (error) {
      return this.noCandidate({
        symbol, timeframe, candleId, createdAt,
        reason: `CONFIDENCE_VALIDATION_FAILED:${error.message}`,
        strategyResults
      });
    }

    const minimum = this.decisionConfig.minimumConfidence;
    if (!Number.isFinite(minimum) || minimum < 0 || minimum > 100) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: 'MINIMUM_CONFIDENCE_NOT_CONFIGURED', strategyResults });
    }
    if (confidence.score < minimum) {
      return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: 'CONFIDENCE_BELOW_CONFIGURED_MINIMUM', strategyResults });
    }

    // A proposal is not executable unless a strategy supplied a complete, validated plan.
    const plans = selected.map(validTradePlan).filter(Boolean);
    const tradePlan = plans.length === 1 ? plans[0] : null;
    return {
      schemaVersion: 1,
      decisionId: randomUUID(),
      symbol,
      timeframe,
      candleId,
      direction: directions[0],
      status: 'PENDING_CONFIRMATION',
      outcome: 'CANDIDATE_PROPOSAL',
      confidence,
      strategyEvidence: selected,
      ...(tradePlan ? { tradePlan, ...tradePlan } : {}),
      rejectionReasons: [],
      createdAt,
      calculationVersion: confidence.calculationVersion
    };
  }

  noCandidate({ symbol, timeframe, candleId, createdAt, reason, strategyResults = [] }) {
    return {
      schemaVersion: 1,
      decisionId: randomUUID(),
      symbol,
      timeframe,
      candleId,
      direction: 'NONE',
      status: 'NO_CANDIDATE',
      outcome: 'NO_CANDIDATE',
      confidence: null,
      strategyEvidence: strategyResults,
      rejectionReasons: [reason],
      createdAt
    };
  }
}

export default DecisionEngine;

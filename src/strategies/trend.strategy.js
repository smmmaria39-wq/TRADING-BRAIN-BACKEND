// ===============================================
// File: src/strategies/trend.strategy.js
// Purpose: Evaluate the configured trend evidence produced by timeframe analysis.
// ===============================================
export class TrendStrategy {
  constructor({ enabled = true, allowedStrengths = [] } = {}) { this.enabled = enabled; this.allowedStrengths = new Set(allowedStrengths); }
  evaluate(input = {}) {
    const trend = input.features?.trend || input.features?.marketContext?.trend;
    const base = { strategy: 'TREND', evaluatedAt: new Date().toISOString(), evidence: [] };
    if (!this.enabled || !trend) return { ...base, status: 'NOT_APPLICABLE', direction: 'NEUTRAL' };
    const raw = typeof trend === 'string' ? trend : trend.direction;
    const direction = raw === 'UPTREND' ? 'BULLISH' : raw === 'DOWNTREND' ? 'BEARISH' : 'NEUTRAL';
    const strength = typeof trend === 'object' ? (trend.strength ?? trend.trendStrength ?? null) : null;
    const accepted = direction !== 'NEUTRAL' && (!this.allowedStrengths.size || this.allowedStrengths.has(strength));
    return { ...base, status: accepted ? 'SIGNAL' : 'NO_SIGNAL', direction: accepted ? direction : 'NEUTRAL', evidence: [{ type: 'TREND_DIRECTION', value: raw }, { type: 'TREND_STRENGTH', value: strength }] };
  }
}
export default TrendStrategy;

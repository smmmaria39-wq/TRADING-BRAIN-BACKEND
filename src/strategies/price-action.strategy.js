// ===============================================
// File: src/strategies/price-action.strategy.js
// Purpose: Evaluate configured candle-pattern evidence.
// ===============================================
export class PriceActionStrategy {
  constructor({ enabled = true, acceptedPatternNames = [] } = {}) { this.enabled = enabled; this.patterns = new Set(acceptedPatternNames); }
  evaluate(input = {}) {
    const action = input.features?.priceAction || input.features?.candles;
    const base = { strategy: 'PRICE_ACTION', evaluatedAt: new Date().toISOString(), evidence: [] };
    if (!this.enabled || !action) return { ...base, status: 'NOT_APPLICABLE', direction: 'NEUTRAL' };
    const patterns = Array.isArray(action.patterns) ? action.patterns : [];
    const found = patterns.filter(pattern => (!this.patterns.size || this.patterns.has(pattern.name)) && ['BULLISH', 'BEARISH', 'POTENTIAL_BULLISH', 'POTENTIAL_BEARISH'].includes(pattern.direction));
    const directions = new Set(found.map(pattern => pattern.direction.replace('POTENTIAL_', '')));
    const direction = directions.size === 1 ? [...directions][0] : 'NEUTRAL';
    return { ...base, status: direction !== 'NEUTRAL' ? 'SIGNAL' : 'NO_SIGNAL', direction, evidence: found.map(pattern => ({ type: 'PRICE_ACTION_PATTERN', value: pattern.name, details: pattern.evidence ?? null })) };
  }
}
export default PriceActionStrategy;

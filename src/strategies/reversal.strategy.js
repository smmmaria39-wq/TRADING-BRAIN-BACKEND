// ===============================================
// File: src/strategies/reversal.strategy.js
// Purpose: Evaluate configured reversal patterns against market structure.
// ===============================================
export class ReversalStrategy {
  constructor({ enabled = true, acceptedPatternNames = [] } = {}) { this.enabled = enabled; this.patterns = new Set(acceptedPatternNames); }
  evaluate(input = {}) {
    const structure = input.features?.structure || input.features?.marketStructure;
    const patterns = input.features?.candles?.patterns || input.features?.priceAction?.patterns || [];
    const base = { strategy: 'REVERSAL', evaluatedAt: new Date().toISOString(), evidence: [] };
    if (!this.enabled || !structure || !Array.isArray(patterns)) return { ...base, status: 'NOT_APPLICABLE', direction: 'NEUTRAL' };
    const opposing = structure.direction === 'UPTREND' ? 'BEARISH' : structure.direction === 'DOWNTREND' ? 'BULLISH' : 'NEUTRAL';
    const accepted = patterns.filter(pattern => (!this.patterns.size || this.patterns.has(pattern.name)) && (pattern.direction === opposing || pattern.direction === `POTENTIAL_${opposing}`));
    const signal = opposing !== 'NEUTRAL' && accepted.length > 0;
    return { ...base, status: signal ? 'SIGNAL' : 'NO_SIGNAL', direction: signal ? opposing : 'NEUTRAL', evidence: signal ? accepted.map(pattern => ({ type: 'REVERSAL_PATTERN', value: pattern.name, priorStructure: structure.direction })) : [] };
  }
}
export default ReversalStrategy;

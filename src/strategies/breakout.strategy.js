// ===============================================
// File: src/strategies/breakout.strategy.js
// Purpose: Evaluate completed-candle breakout evidence supplied by analysis.
// ===============================================
export class BreakoutStrategy {
  constructor({ enabled = true } = {}) { this.enabled = enabled; }
  evaluate(input = {}) {
    const breakout = input.features?.breakout;
    const base = { strategy: 'BREAKOUT', evaluatedAt: new Date().toISOString(), evidence: [] };
    if (!this.enabled || !breakout) return { ...base, status: 'NOT_APPLICABLE', direction: 'NEUTRAL' };
    const direction = ['BULLISH', 'BEARISH'].includes(breakout.direction) ? breakout.direction : 'NEUTRAL';
    const confirmed = breakout.status === 'BREAKOUT_CONFIRMED' && direction !== 'NEUTRAL' && breakout.confirmedByClose !== false;
    return { ...base, status: confirmed ? 'SIGNAL' : 'NO_SIGNAL', direction: confirmed ? direction : 'NEUTRAL', evidence: [{ type: 'BREAKOUT_STATUS', value: breakout.status }, { type: 'BREAKOUT_ZONE', value: breakout.zone ?? null }, { type: 'CANDLE_TIME', value: breakout.candleTime ?? null }] };
  }
}
export default BreakoutStrategy;

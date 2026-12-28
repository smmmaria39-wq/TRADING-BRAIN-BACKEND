// ===============================================
// File: src/risk/drawdown.manager.js
// Purpose: Measure virtual-equity drawdown and request a configured simulation pause when its cap is reached.
// ===============================================


export class DrawdownManager {
  constructor({ maximumDrawdownFraction, pause } = {}) {
    if (!Number.isFinite(maximumDrawdownFraction) || maximumDrawdownFraction <= 0 || maximumDrawdownFraction >= 1) throw new Error('maximumDrawdownFraction must be explicitly configured between 0 and 1.');
    this.maximum = maximumDrawdownFraction; this.pause = pause;
  }
  evaluate({ peakEquity, currentEquity } = {}) {
    const peak = Number(peakEquity), current = Number(currentEquity);
    if (![peak,current].every(Number.isFinite) || peak <= 0 || current < 0) throw new Error('Valid positive peakEquity and non-negative currentEquity are required.');
    const drawdownFraction = Math.max(0, (peak-current)/peak); return { drawdownFraction, maximumDrawdownFraction: this.maximum, breached: drawdownFraction >= this.maximum };
  }
  async enforce(snapshot) { const result = this.evaluate(snapshot); if (result.breached) { if (typeof this.pause !== 'function') throw new Error('Drawdown breached but no pause handler is configured.'); await this.pause('Configured virtual-equity drawdown limit reached.'); } return result; }
}
export default DrawdownManager;

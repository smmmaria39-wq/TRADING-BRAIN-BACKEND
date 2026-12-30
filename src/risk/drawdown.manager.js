// ===============================================
// File: src/risk/drawdown.manager.js
// Purpose: Track virtual peak drawdown and optional daily-loss guardrails.
// ===============================================
export class DrawdownManager {
  constructor({ maximumDrawdownFraction, maximumDailyLossFraction = null, pause } = {}) {
    if (!Number.isFinite(maximumDrawdownFraction) || maximumDrawdownFraction <= 0 || maximumDrawdownFraction >= 1) throw new Error('maximumDrawdownFraction must be explicitly configured between 0 and 1.');
    if (maximumDailyLossFraction !== null && (!Number.isFinite(maximumDailyLossFraction) || maximumDailyLossFraction <= 0 || maximumDailyLossFraction >= 1)) throw new Error('maximumDailyLossFraction must be null or between 0 and 1.');
    this.maximum = maximumDrawdownFraction; this.maximumDaily = maximumDailyLossFraction; this.pause = pause;
  }
  evaluate({ peakEquity, currentEquity, dailyStartingEquity, dailyRealizedPnl = 0 } = {}) {
    const peak = Number(peakEquity), current = Number(currentEquity);
    if (![peak, current].every(Number.isFinite) || peak <= 0 || current < 0) throw new Error('Valid positive peakEquity and non-negative currentEquity are required.');
    const drawdownFraction = Math.max(0, (peak - current) / peak);
    let dailyLossFraction = 0;
    if (this.maximumDaily !== null) {
      const start = Number(dailyStartingEquity), pnl = Number(dailyRealizedPnl);
      if (!Number.isFinite(start) || start <= 0 || !Number.isFinite(pnl)) throw new Error('Valid dailyStartingEquity and dailyRealizedPnl are required when daily loss limits are enabled.');
      dailyLossFraction = Math.max(0, -pnl / start);
    }
    return { drawdownFraction, maximumDrawdownFraction: this.maximum, breached: drawdownFraction >= this.maximum, dailyLossFraction, maximumDailyLossFraction: this.maximumDaily, dailyLossBreached: this.maximumDaily !== null && dailyLossFraction >= this.maximumDaily };
  }
  async enforce(snapshot) {
    const result = this.evaluate(snapshot);
    if (result.breached || result.dailyLossBreached) {
      if (typeof this.pause !== 'function') throw new Error('Risk limit breached but no pause handler is configured.');
      await this.pause(result.dailyLossBreached ? 'Configured virtual daily-loss limit reached.' : 'Configured virtual-equity drawdown limit reached.');
    }
    return { ...result, action: result.breached || result.dailyLossBreached ? 'PAUSE_REQUIRED' : 'CONTINUE' };
  }
}
export default DrawdownManager;

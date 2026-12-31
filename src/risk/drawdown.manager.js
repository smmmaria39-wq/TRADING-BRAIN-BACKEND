// ===============================================
// File: src/risk/drawdown.manager.js
// Purpose: Account-equity high-water-mark and daily drawdown controls.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
export class DrawdownManager {
  constructor({ mode = 'PAPER', maximumDrawdownFraction = null, maximumDailyLossFraction = null, pause } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported drawdown mode.');
    if (mode === 'PAPER') maximumDailyLossFraction ??= 0.02;
    if (maximumDrawdownFraction !== null && (!Number.isFinite(maximumDrawdownFraction) || maximumDrawdownFraction <= 0 || maximumDrawdownFraction >= 1)) throw new Error('maximumDrawdownFraction must be null or a positive fraction below 1.');
    if (!Number.isFinite(maximumDailyLossFraction) || maximumDailyLossFraction <= 0 || maximumDailyLossFraction >= 1) throw new Error(`${mode} maximumDailyLossFraction must be explicitly configured as a positive fraction below 1.`);
    this.mode = mode; this.maximum = maximumDrawdownFraction; this.maximumDaily = maximumDailyLossFraction; this.pause = pause;
  }
  evaluate({ peakEquity, currentEquity, dailyStartingEquity, dailyRealizedPnl, dailyUnrealizedPnl, mode = this.mode } = {}) {
    if (mode !== this.mode) throw new Error('Drawdown mode mismatch.');
    const peak = Number(peakEquity), current = Number(currentEquity), start = Number(dailyStartingEquity), realized = Number(dailyRealizedPnl), unrealized = Number(dailyUnrealizedPnl);
    if (![peak, current, start, realized, unrealized].every(Number.isFinite) || peak <= 0 || current < 0 || start <= 0) throw new Error('Complete broker/account equity and realised/unrealised daily P&L data are required.');
    const drawdownFraction = Math.max(0, (peak - current) / peak);
    const dailyEquity = start + realized + unrealized;
    const dailyLossFraction = Math.max(0, (start - dailyEquity) / start);
    return { mode, drawdownFraction, maximumDrawdownFraction: this.maximum, breached: this.maximum !== null && drawdownFraction >= this.maximum, dailyLossFraction, maximumDailyLossFraction: this.maximumDaily, dailyLossBreached: dailyLossFraction >= this.maximumDaily, dailyStartingEquity: start, currentEquity: current, peakEquity: peak, dailyEquity, includesUnrealized: true };
  }
  async enforce(snapshot) {
    const result = this.evaluate(snapshot);
    if (result.breached || result.dailyLossBreached) {
      if (typeof this.pause !== 'function') throw new Error('Drawdown breached but no safety pause handler is configured.');
      await this.pause(`${result.mode} drawdown limit reached.`);
    }
    return result;
  }
}
export default DrawdownManager;

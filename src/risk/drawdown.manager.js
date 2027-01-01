// ===============================================
// File: src/risk/drawdown.manager.js
// Purpose: Track equity high-water marks and enforce account/daily drawdown caps.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
export class DrawdownManager {
  constructor({ mode = 'PAPER', maximumDrawdownFraction = null, maximumDailyLossFraction = null, pause, clock = () => Date.now() } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported drawdown mode.');
    if (mode === 'PAPER') maximumDailyLossFraction ??= 0.02;
    if (maximumDrawdownFraction !== null && (!Number.isFinite(maximumDrawdownFraction) || maximumDrawdownFraction <= 0 || maximumDrawdownFraction >= 1)) throw new Error('maximumDrawdownFraction must be null or a positive fraction below 1.');
    if (!Number.isFinite(maximumDailyLossFraction) || maximumDailyLossFraction <= 0 || maximumDailyLossFraction >= 1) throw new Error(`${mode} maximumDailyLossFraction must be explicitly configured as a positive fraction below 1.`);
    if (typeof clock !== 'function') throw new TypeError('clock must be a function.');
    this.mode = mode; this.maximum = maximumDrawdownFraction; this.maximumDaily = maximumDailyLossFraction; this.pause = pause; this.clock = clock; this.highWaterMarks = new Map();
  }
  updateHighWaterMark(accountId, equity) {
    if (!accountId || !Number.isFinite(equity) || equity <= 0) throw new Error('A valid accountId and positive equity are required.');
    const key = `${this.mode}:${accountId}`; const prior = this.highWaterMarks.get(key) || 0; const peak = Math.max(prior, equity); this.highWaterMarks.set(key, peak); return peak;
  }
  evaluate({ accountId, peakEquity, currentEquity, dailyStartingEquity, dailyRealizedPnl, dailyUnrealizedPnl, mode = this.mode } = {}) {
    if (mode !== this.mode) throw new Error('Drawdown mode mismatch.');
    const current = Number(currentEquity), start = dailyStartingEquity == null ? Number(peakEquity) : Number(dailyStartingEquity), realized = dailyRealizedPnl == null ? 0 : Number(dailyRealizedPnl), unrealized = dailyUnrealizedPnl == null ? 0 : Number(dailyUnrealizedPnl);
    if (![current, start, realized, unrealized].every(Number.isFinite) || current <= 0 || start <= 0) throw new Error('Complete positive equity and finite daily P&L data are required.');
    const trackedPeak = accountId ? this.updateHighWaterMark(accountId, current) : null;
    const suppliedPeak = peakEquity == null ? null : Number(peakEquity);
    if (suppliedPeak !== null && (!Number.isFinite(suppliedPeak) || suppliedPeak <= 0)) throw new Error('peakEquity must be positive and finite.');
    const peak = Math.max(current, suppliedPeak || 0, trackedPeak || 0);
    const drawdownFraction = Math.max(0, (peak - current) / peak);
    const dailyEquity = start + realized + unrealized;
    const dailyLossFraction = Math.max(0, (start - dailyEquity) / start);
    return { mode, drawdownFraction, maximumDrawdownFraction: this.maximum, breached: this.maximum !== null && drawdownFraction >= this.maximum, dailyLossFraction, maximumDailyLossFraction: this.maximumDaily, dailyLossBreached: dailyLossFraction >= this.maximumDaily, dailyStartingEquity: start, currentEquity: current, peakEquity: peak, dailyEquity, includesUnrealized: true, checkedAt: new Date(this.clock()).toISOString() };
  }
  async enforce(snapshot) { const result = this.evaluate(snapshot); if (result.breached || result.dailyLossBreached) { if (typeof this.pause !== 'function') throw new Error('Drawdown breached but no safety pause handler is configured.'); await this.pause(`${result.mode} drawdown limit reached.`); } return result; }
}
export default DrawdownManager;

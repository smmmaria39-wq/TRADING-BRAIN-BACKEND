// ===============================================
// File: src/risk/exposure.manager.js
// Purpose: Fail-closed, mode-isolated portfolio and symbol exposure accounting.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
const finiteNonNegative = value => Number.isFinite(Number(value)) && Number(value) >= 0;
export class ExposureManager {
  constructor({ mode = 'PAPER', maxPortfolioExposure, maxSymbolExposure, maxPortfolioExposureFraction, maxSymbolExposureFraction } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported exposure mode.');
    const amountCaps = [maxPortfolioExposure, maxSymbolExposure].every(v => Number.isFinite(v) && v > 0);
    const fractionCaps = [maxPortfolioExposureFraction, maxSymbolExposureFraction].every(v => Number.isFinite(v) && v > 0 && v < 1);
    this.policyConfigured = amountCaps || fractionCaps;
    this.mode = mode; this.portfolioCap = maxPortfolioExposure; this.symbolCap = maxSymbolExposure; this.portfolioFraction = maxPortfolioExposureFraction; this.symbolFraction = maxSymbolExposureFraction;
  }
  evaluate({ positions = [], symbol, proposedExposure, accountEquity, mode = this.mode } = {}) {
    const key = String(symbol || '').trim().toUpperCase();
    if (mode !== this.mode) return { allowed: false, mode, reasons: ['MODE_MISMATCH'] };
    if (!this.policyConfigured) return { allowed: false, mode, reasons: ['EXPOSURE_POLICY_NOT_CONFIGURED'] };
    if (!Array.isArray(positions) || !key || !Number.isFinite(proposedExposure) || proposedExposure <= 0) return { allowed: false, mode, currentPortfolioExposure: null, currentSymbolExposure: null, proposedExposure, reasons: ['INVALID_EXPOSURE_INPUT'] };
    if (positions.some(p => p?.status === 'OPEN' && p.mode && p.mode !== mode)) return { allowed: false, mode, reasons: ['CROSS_MODE_POSITION_PRESENT'] };
    const open = positions.filter(p => p?.status === 'OPEN' && (p.mode || 'PAPER') === mode);
    let total = 0, same = 0;
    for (const position of open) {
      if (!finiteNonNegative(position.exposure) || !String(position.symbol || '').trim()) return { allowed: false, mode, currentPortfolioExposure: null, currentSymbolExposure: null, proposedExposure, reasons: ['INVALID_EXISTING_POSITION_EXPOSURE'] };
      const value = Number(position.exposure); total += value; if (String(position.symbol).toUpperCase() === key) same += value;
    }
    const equity = Number(accountEquity);
    const portfolioCap = Number.isFinite(this.portfolioFraction) ? equity * this.portfolioFraction : this.portfolioCap;
    const symbolCap = Number.isFinite(this.symbolFraction) ? equity * this.symbolFraction : this.symbolCap;
    if (!Number.isFinite(portfolioCap) || portfolioCap <= 0 || !Number.isFinite(symbolCap) || symbolCap <= 0) return { allowed: false, mode, reasons: ['EXPOSURE_CAPITAL_BASE_UNAVAILABLE'] };
    const reasons = [];
    if (total + proposedExposure > portfolioCap) reasons.push('PORTFOLIO_EXPOSURE_LIMIT');
    if (same + proposedExposure > symbolCap) reasons.push('SYMBOL_EXPOSURE_LIMIT');
    return { allowed: reasons.length === 0, mode, currentPortfolioExposure: total, currentSymbolExposure: same, proposedExposure, resultingPortfolioExposure: total + proposedExposure, resultingSymbolExposure: same + proposedExposure, caps: { portfolio: portfolioCap, symbol: symbolCap }, reasons };
  }
}
export default ExposureManager;

// ===============================================
// File: src/risk/exposure.manager.js
// Purpose: Mode-aware per-symbol and portfolio exposure validation.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
export class ExposureManager {
  constructor({ mode = 'PAPER', maxPortfolioExposure, maxSymbolExposure } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported exposure mode.');
    if (![maxPortfolioExposure, maxSymbolExposure].every(v => Number.isFinite(v) && v > 0)) throw new Error('Exposure caps must be explicitly configured as positive amounts; no live defaults are supplied.');
    this.mode = mode; this.portfolioCap = maxPortfolioExposure; this.symbolCap = maxSymbolExposure;
  }
  evaluate({ positions = [], symbol, proposedExposure, mode = this.mode } = {}) {
    if (mode !== this.mode) return { allowed: false, mode, reasons: ['MODE_MISMATCH'] };
    if (!Array.isArray(positions) || !symbol || !Number.isFinite(proposedExposure) || proposedExposure <= 0) return { allowed: false, mode, currentPortfolioExposure: null, currentSymbolExposure: null, proposedExposure, reasons: ['INVALID_EXPOSURE_INPUT'] };
    const open = positions.filter(p => p?.status === 'OPEN' && (p.mode || 'PAPER') === mode);
    let total = 0, same = 0;
    for (const position of open) {
      const value = Number(position.exposure);
      if (!Number.isFinite(value) || value < 0) return { allowed: false, mode, currentPortfolioExposure: null, currentSymbolExposure: null, proposedExposure, reasons: ['INVALID_EXISTING_POSITION_EXPOSURE'] };
      total += value; if (String(position.symbol).toUpperCase() === String(symbol).toUpperCase()) same += value;
    }
    const reasons = [];
    if (total + proposedExposure > this.portfolioCap) reasons.push('PORTFOLIO_EXPOSURE_LIMIT');
    if (same + proposedExposure > this.symbolCap) reasons.push('SYMBOL_EXPOSURE_LIMIT');
    return { allowed: reasons.length === 0, mode, currentPortfolioExposure: total, currentSymbolExposure: same, proposedExposure, resultingPortfolioExposure: total + proposedExposure, resultingSymbolExposure: same + proposedExposure, reasons };
  }
}
export default ExposureManager;

// ===============================================
// File: src/risk/exposure.manager.js
// Purpose: Fail-closed combined PAPER exposure validation.
// ===============================================
export class ExposureManager {
  constructor({ maxPortfolioExposure, maxSymbolExposure } = {}) {
    for (const [name, value] of Object.entries({ maxPortfolioExposure, maxSymbolExposure })) if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be explicitly configured as a positive amount.`);
    this.portfolioCap = maxPortfolioExposure; this.symbolCap = maxSymbolExposure;
  }
  evaluate({ positions = [], symbol, proposedExposure } = {}) {
    if (!Array.isArray(positions) || !symbol || !Number.isFinite(proposedExposure) || proposedExposure <= 0) return { allowed: false, currentPortfolioExposure: null, currentSymbolExposure: null, proposedExposure, reasons: ['INVALID_EXPOSURE_INPUT'] };
    const open = positions.filter(p => p?.status === 'OPEN' && (!p.mode || p.mode === 'PAPER'));
    let total = 0, same = 0;
    for (const position of open) {
      const value = Number(position.exposure);
      if (!Number.isFinite(value) || value < 0) return { allowed: false, currentPortfolioExposure: null, currentSymbolExposure: null, proposedExposure, reasons: ['INVALID_EXISTING_POSITION_EXPOSURE'] };
      total += value; if (position.symbol === symbol) same += value;
    }
    const reasons = [];
    if (total + proposedExposure > this.portfolioCap) reasons.push('PORTFOLIO_EXPOSURE_LIMIT');
    if (same + proposedExposure > this.symbolCap) reasons.push('SYMBOL_EXPOSURE_LIMIT');
    return { allowed: reasons.length === 0, currentPortfolioExposure: total, currentSymbolExposure: same, proposedExposure, resultingPortfolioExposure: total + proposedExposure, resultingSymbolExposure: same + proposedExposure, reasons };
  }
}
export default ExposureManager;

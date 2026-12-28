// ===============================================
// File: src/risk/exposure.manager.js
// Purpose: Measure simulated per-symbol and portfolio exposure against explicit configured caps.
// ===============================================


export class ExposureManager {
  constructor({ maxPortfolioExposure, maxSymbolExposure } = {}) {
    for (const [name,value] of Object.entries({maxPortfolioExposure,maxSymbolExposure})) if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be explicitly configured as a positive amount.`);
    this.portfolioCap = maxPortfolioExposure; this.symbolCap = maxSymbolExposure;
  }
  evaluate({ positions = [], symbol, proposedExposure } = {}) {
    if (!Array.isArray(positions) || !symbol || !Number.isFinite(proposedExposure) || proposedExposure <= 0) throw new TypeError('Valid positions, symbol and proposedExposure are required.');
    const open = positions.filter(p => p.status === 'OPEN'); const total = open.reduce((s,p)=>s+Number(p.exposure || 0),0); const same = open.filter(p=>p.symbol===symbol).reduce((s,p)=>s+Number(p.exposure || 0),0);
    const reasons=[]; if (total+proposedExposure>this.portfolioCap) reasons.push('PORTFOLIO_EXPOSURE_LIMIT'); if (same+proposedExposure>this.symbolCap) reasons.push('SYMBOL_EXPOSURE_LIMIT');
    return { allowed: reasons.length===0, currentPortfolioExposure:total, currentSymbolExposure:same, proposedExposure, reasons };
  }
}
export default ExposureManager;

// ===============================================
// File: src/risk/position.limits.js
// Purpose: Enforce configured virtual-position and per-instrument candidate limits.
// ===============================================


export class PositionLimits {
  constructor({ maxOpenPositions, maxPerSymbol = 1 } = {}) {
    if (!Number.isInteger(maxOpenPositions) || maxOpenPositions < 1) throw new Error('maxOpenPositions must be explicitly configured as a positive integer.');
    if (!Number.isInteger(maxPerSymbol) || maxPerSymbol !== 1) throw new Error('maxPerSymbol must be 1 to preserve the documented one-candidate-per-instrument rule.');
    this.maxOpenPositions = maxOpenPositions; this.maxPerSymbol = maxPerSymbol;
  }
  evaluate({ positions = [], symbol, activeCandidates = [] } = {}) {
    if (!Array.isArray(positions) || !Array.isArray(activeCandidates) || !symbol) throw new TypeError('Positions, activeCandidates and symbol are required.');
    const open = positions.filter(p => p.status === 'OPEN'); const sameSymbol = open.filter(p => p.symbol === symbol);
    const candidates = activeCandidates.filter(c => c.symbol === symbol && c.active === true);
    const reasons = []; if (open.length >= this.maxOpenPositions) reasons.push('PORTFOLIO_POSITION_LIMIT'); if (sameSymbol.length >= this.maxPerSymbol) reasons.push('SYMBOL_POSITION_LIMIT'); if (candidates.length >= 1) reasons.push('ACTIVE_CANDIDATE_EXISTS');
    return { allowed: reasons.length === 0, openPositionCount: open.length, sameSymbolCount: sameSymbol.length, reasons };
  }
}
export default PositionLimits;

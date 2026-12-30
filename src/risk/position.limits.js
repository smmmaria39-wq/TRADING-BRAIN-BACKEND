// ===============================================
// File: src/risk/position.limits.js
// Purpose: Enforce configurable PAPER position and candidate limits.
// ===============================================
export class PositionLimits {
  constructor({ maxOpenPositions, maxPerSymbol = 1 } = {}) {
    if (!Number.isInteger(maxOpenPositions) || maxOpenPositions < 1) throw new Error('maxOpenPositions must be explicitly configured as a positive integer.');
    if (!Number.isInteger(maxPerSymbol) || maxPerSymbol < 1 || maxPerSymbol > maxOpenPositions) throw new Error('maxPerSymbol must be a positive integer no greater than maxOpenPositions.');
    this.maxOpenPositions = maxOpenPositions;
    this.maxPerSymbol = maxPerSymbol;
  }
  evaluate({ positions = [], symbol, activeCandidates = [] } = {}) {
    if (!Array.isArray(positions) || !Array.isArray(activeCandidates) || !symbol) throw new TypeError('Positions, activeCandidates and symbol are required.');
    if (positions.some(p => p?.status === 'OPEN' && p.mode && p.mode !== 'PAPER')) return { allowed: false, reasons: ['NON_PAPER_POSITION_PRESENT'] };
    const open = positions.filter(p => p?.status === 'OPEN' && (!p.mode || p.mode === 'PAPER'));
    const sameSymbol = open.filter(p => p.symbol === symbol);
    const candidates = activeCandidates.filter(c => c?.symbol === symbol && c.active === true);
    const reasons = [];
    if (open.length >= this.maxOpenPositions) reasons.push('PORTFOLIO_POSITION_LIMIT');
    if (sameSymbol.length >= this.maxPerSymbol) reasons.push('SYMBOL_POSITION_LIMIT');
    if (candidates.length >= this.maxPerSymbol) reasons.push('ACTIVE_CANDIDATE_EXISTS');
    return { allowed: reasons.length === 0, openPositionCount: open.length, sameSymbolCount: sameSymbol.length, activeCandidateCount: candidates.length, reasons };
  }
}
export default PositionLimits;

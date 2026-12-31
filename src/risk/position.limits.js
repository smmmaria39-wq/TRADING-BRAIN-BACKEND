// ===============================================
// File: src/risk/position.limits.js
// Purpose: Enforce explicit mode-specific position caps.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
export class PositionLimits {
  constructor({ mode = 'PAPER', maxOpenPositions, maxPerSymbol = mode === 'PAPER' ? 1 : undefined } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported position-limit mode.');
    if (!Number.isInteger(maxOpenPositions) || maxOpenPositions < 1) throw new Error(`${mode} maxOpenPositions must be explicitly configured as a positive integer.`);
    if (!Number.isInteger(maxPerSymbol) || maxPerSymbol < 1 || maxPerSymbol > maxOpenPositions) throw new Error(`${mode} maxPerSymbol must be explicitly configured as a positive integer no greater than maxOpenPositions.`);
    this.mode = mode; this.maxOpenPositions = maxOpenPositions; this.maxPerSymbol = maxPerSymbol;
  }
  evaluate({ positions = [], symbol, activeCandidates = [], mode = this.mode } = {}) {
    if (mode !== this.mode) return { allowed: false, mode, reasons: ['MODE_MISMATCH'] };
    if (!Array.isArray(positions) || !Array.isArray(activeCandidates) || !symbol) throw new TypeError('Positions, activeCandidates and symbol are required.');
    if (positions.some(p => p?.status === 'OPEN' && p.mode && p.mode !== mode)) return { allowed: false, mode, reasons: ['CROSS_MODE_POSITION_PRESENT'] };
    const open = positions.filter(p => p?.status === 'OPEN' && (p.mode || 'PAPER') === mode);
    const normalizedSymbol = String(symbol).toUpperCase();
    const sameSymbol = open.filter(p => String(p.symbol).toUpperCase() === normalizedSymbol);
    const candidates = activeCandidates.filter(c => String(c?.symbol || '').toUpperCase() === normalizedSymbol && c.active === true && (!c.mode || c.mode === mode));
    const reasons = [];
    if (open.length >= this.maxOpenPositions) reasons.push('PORTFOLIO_POSITION_LIMIT');
    if (sameSymbol.length >= this.maxPerSymbol) reasons.push('SYMBOL_POSITION_LIMIT');
    if (candidates.length >= this.maxPerSymbol) reasons.push('ACTIVE_CANDIDATE_EXISTS');
    return { allowed: reasons.length === 0, mode, openPositionCount: open.length, sameSymbolCount: sameSymbol.length, activeCandidateCount: candidates.length, reasons };
  }
}
export default PositionLimits;

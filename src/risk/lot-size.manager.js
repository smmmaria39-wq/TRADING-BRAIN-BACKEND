// ===============================================
// File: src/risk/lot-size.manager.js
// Purpose: Conservative PAPER-only sizing using explicit account and instrument metadata.
// ===============================================
export class LotSizeManager {
  constructor({ riskFraction, unitsPerLot, minimumSize, maximumSize, sizeStep, maxRiskFraction = riskFraction } = {}) {
    if (!Number.isFinite(riskFraction) || riskFraction <= 0 || riskFraction >= 1) throw new Error('riskFraction must be explicitly configured between 0 and 1.');
    for (const [key, value] of Object.entries({ unitsPerLot, minimumSize, maximumSize, sizeStep })) if (!Number.isFinite(value) || value <= 0) throw new Error(`${key} must be explicitly configured as positive.`);
    if (minimumSize > maximumSize) throw new Error('minimumSize cannot exceed maximumSize.');
    if (!Number.isFinite(maxRiskFraction) || maxRiskFraction <= 0 || maxRiskFraction >= 1 || riskFraction > maxRiskFraction) throw new Error('riskFraction exceeds the configured maximum risk fraction.');
    this.config = { riskFraction, unitsPerLot, minimumSize, maximumSize, sizeStep, maxRiskFraction };
  }

  calculate({ virtualEquity, entryPrice, stopLoss, instrument = {} } = {}) {
    const equity = Number(virtualEquity), entry = Number(entryPrice), stop = Number(stopLoss);
    const distance = Math.abs(entry - stop);
    if (![equity, entry, stop].every(Number.isFinite) || equity <= 0 || entry <= 0 || distance <= 0) return { allowed: false, size: 0, reason: 'INVALID_SIZING_INPUT' };

    // Prefer broker/instrument economics when explicitly supplied. No guessed contract values.
    const tickSize = Number(instrument.tickSize), tickValuePerLot = Number(instrument.tickValuePerLot);
    let lossPerLot;
    if (Number.isFinite(tickSize) && tickSize > 0 && Number.isFinite(tickValuePerLot) && tickValuePerLot > 0) {
      lossPerLot = (distance / tickSize) * tickValuePerLot;
    } else {
      lossPerLot = distance * this.config.unitsPerLot;
    }
    if (!Number.isFinite(lossPerLot) || lossPerLot <= 0) return { allowed: false, size: 0, reason: 'INVALID_INSTRUMENT_METADATA' };

    const riskBudget = equity * this.config.riskFraction;
    const rawSize = riskBudget / lossPerLot;
    const steppedSize = Math.floor((rawSize + Number.EPSILON) / this.config.sizeStep) * this.config.sizeStep;
    const size = Number(Math.min(this.config.maximumSize, steppedSize).toFixed(8));
    const minimumRisk = lossPerLot * this.config.minimumSize;
    if (size < this.config.minimumSize || minimumRisk > riskBudget + 1e-10) {
      return { allowed: false, size: 0, riskBudget, minimumRisk, reason: 'MINIMUM_SIZE_EXCEEDS_RISK_BUDGET' };
    }
    return { allowed: true, size, riskBudget, estimatedRisk: lossPerLot * size, mode: 'PAPER', virtualOnly: true };
  }
}
export default LotSizeManager;

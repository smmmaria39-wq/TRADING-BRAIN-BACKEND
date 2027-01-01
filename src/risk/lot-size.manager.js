// ===============================================
// File: src/risk/lot-size.manager.js
// Purpose: Account- and broker-aware position sizing; missing economics block.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
const finitePositive = value => Number.isFinite(Number(value)) && Number(value) > 0;

export class LotSizeManager {
  constructor({ mode = 'PAPER', riskFraction, maxRiskFraction, paperRiskFraction = 0.005, unitsPerLot, minimumSize, maximumSize, sizeStep } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported sizing mode.');
    if (mode === 'PAPER') {
      const fraction = riskFraction ?? paperRiskFraction;
      const maximum = maxRiskFraction ?? Math.max(paperRiskFraction, fraction);
      if (!finitePositive(fraction) || !finitePositive(maximum) || fraction > maximum || maximum > 0.05) throw new Error('PAPER risk fraction must be positive and no greater than its configured 5% hard ceiling.');
      this.riskFraction = fraction; this.maxRiskFraction = maximum;
    } else {
      if (!finitePositive(riskFraction) || !finitePositive(maxRiskFraction) || riskFraction > maxRiskFraction) throw new Error(`${mode} risk fractions must be explicitly configured; PAPER defaults are not inherited.`);
      this.riskFraction = riskFraction; this.maxRiskFraction = maxRiskFraction;
    }
    this.mode = mode; this.legacySizing = { unitsPerLot, minimumSize, maximumSize, sizeStep };
  }

  calculate({ virtualEquity, accountEquity, equity, entryPrice, stopLoss, instrument = {}, accountCurrency, mode = this.mode } = {}) {
    if (mode !== this.mode) return { allowed: false, size: 0, mode, reason: 'MODE_MISMATCH' };
    const availableEquity = mode === 'PAPER' ? Number(virtualEquity ?? equity) : Number(accountEquity ?? equity);
    const entry = Number(entryPrice), stop = Number(stopLoss), distance = Math.abs(entry - stop);
    if (![availableEquity, entry, stop].every(Number.isFinite) || availableEquity <= 0 || entry <= 0 || stop <= 0 || distance <= 0) return { allowed: false, size: 0, mode, reason: 'INVALID_SIZING_INPUT' };
    if (!instrument || typeof instrument !== 'object' || Array.isArray(instrument)) return { allowed: false, size: 0, mode, reason: 'INSTRUMENT_METADATA_INVALID' };
    const legacy = this.legacySizing;
    if (finitePositive(legacy.unitsPerLot) && finitePositive(legacy.minimumSize) && finitePositive(legacy.maximumSize) && finitePositive(legacy.sizeStep)) {
      const lossPerLot = distance * Number(legacy.unitsPerLot); const riskBudget = availableEquity * this.riskFraction;
      const rawSize = riskBudget / lossPerLot; const size = Math.floor((rawSize + Number.EPSILON) / legacy.sizeStep) * legacy.sizeStep;
      const minimumRisk = lossPerLot * legacy.minimumSize;
      if (size < legacy.minimumSize || minimumRisk > riskBudget) return { allowed: false, size: 0, mode, riskBudget, minimumRisk, reason: 'MINIMUM_SIZE_EXCEEDS_RISK_BUDGET' };
      return { allowed: true, size: Number(Math.min(legacy.maximumSize, size).toFixed(8)), mode, riskBudget, estimatedRisk: lossPerLot * size, virtualOnly: mode === 'PAPER' };
    }
    const tickSize = Number(instrument.tickSize), tickValue = Number(instrument.tickValuePerLot ?? instrument.tickValue), minimum = Number(instrument.minimumLot ?? instrument.volumeMin), maximum = Number(instrument.maximumLot ?? instrument.volumeMax), step = Number(instrument.lotStep ?? instrument.volumeStep);
    const profitCurrency = String(instrument.profitCurrency || '').trim();
    const conversionRate = instrument.accountCurrencyConversionRate == null ? null : Number(instrument.accountCurrencyConversionRate);
    if (!finitePositive(instrument.contractSize) || !finitePositive(tickSize) || !finitePositive(tickValue) || !finitePositive(minimum) || !finitePositive(maximum) || maximum < minimum || !finitePositive(step) || !accountCurrency || !profitCurrency || !finitePositive(conversionRate ?? (profitCurrency === accountCurrency ? 1 : NaN))) {
      return { allowed: false, size: 0, mode, reason: 'MISSING_OR_INVALID_BROKER_ECONOMICS', required: ['equity', 'tickSize', 'tickValuePerLot', 'contractSize', 'profitCurrency', 'accountCurrencyConversionRate', 'minimumLot', 'maximumLot', 'lotStep'] };
    }
    if (Number.isFinite(instrument.volumeMin) && Number.isFinite(instrument.volumeMax) && Number.isFinite(instrument.volumeStep) && instrument.volumeMin > instrument.volumeMax) return { allowed: false, size: 0, mode, reason: 'INVALID_VOLUME_BOUNDS' };
    const conversion = conversionRate ?? 1;
    const lossPerLot = (distance / tickSize) * tickValue * conversion;
    if (!finitePositive(lossPerLot)) return { allowed: false, size: 0, mode, reason: 'INVALID_TICK_ECONOMICS' };
    const riskBudget = availableEquity * this.riskFraction;
    const rawSize = riskBudget / lossPerLot;
    const steppedSize = Math.floor((rawSize + Number.EPSILON) / step) * step;
    const size = Number(Math.min(maximum, steppedSize).toFixed(8));
    const minimumRisk = lossPerLot * minimum;
    if (size < minimum || minimumRisk > riskBudget + 1e-10) return { allowed: false, size: 0, mode, riskBudget, minimumRisk, reason: 'MINIMUM_LOT_EXCEEDS_RISK_BUDGET' };
    const estimatedRisk = lossPerLot * size;
    return { allowed: true, size, rawSize, roundedDownToBrokerStep: size !== rawSize, riskBudget, estimatedRisk, riskFraction: this.riskFraction, mode, virtualOnly: mode === 'PAPER', accountCurrency, profitCurrency, conversionRate: conversion, contractSpecifications: { tickSize, tickValuePerLot: tickValue, contractSize: Number(instrument.contractSize), minimumLot: minimum, maximumLot: maximum, lotStep: step } };
  }
}
export default LotSizeManager;

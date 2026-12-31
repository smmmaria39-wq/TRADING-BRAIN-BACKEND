// ===============================================
// File: src/config/instruments.js
// Purpose: Canonical instrument allowlist and validated broker economics.
// Broker economics are intentionally not guessed or defaulted.
// ===============================================
import { INSTRUMENTS } from '../constants/instruments.js';

const freezeInstrument = (symbol) => Object.freeze({
  symbol,
  enabled: true,
  // Supplied by verified broker metadata in the connector/account batch.
  // null means sizing and broker execution must remain blocked.
  economics: null
});

export const INSTRUMENT_CONFIG = Object.freeze(
  Object.fromEntries(INSTRUMENTS.map((symbol) => [symbol, freezeInstrument(symbol)]))
);

export function getInstrumentConfig(symbol) {
  const key = String(symbol || '').trim().toUpperCase();
  const item = INSTRUMENT_CONFIG[key];
  if (!item) throw new Error(`Unsupported instrument: ${key}`);
  return item;
}

export function getEnabledInstruments() {
  return Object.values(INSTRUMENT_CONFIG).filter((item) => item.enabled).map((item) => item.symbol);
}

export function validateInstrumentEconomics(symbol, economics) {
  const item = getInstrumentConfig(symbol);
  if (!economics || typeof economics !== 'object') {
    return { valid: false, symbol: item.symbol, reason: 'BROKER_ECONOMICS_UNAVAILABLE' };
  }
  const positiveFields = ['tickSize', 'tickValue', 'contractSize'];
  const invalid = positiveFields.filter((key) => !Number.isFinite(Number(economics[key])) || Number(economics[key]) <= 0);
  if (invalid.length) {
    return { valid: false, symbol: item.symbol, reason: 'BROKER_ECONOMICS_INVALID', missingFields: invalid };
  }
  if (typeof economics.baseCurrency !== 'string' || !economics.baseCurrency.trim() ||
      typeof economics.quoteCurrency !== 'string' || !economics.quoteCurrency.trim() ||
      typeof economics.accountCurrency !== 'string' || !economics.accountCurrency.trim()) {
    return { valid: false, symbol: item.symbol, reason: 'CURRENCY_METADATA_MISSING' };
  }
  return { valid: true, symbol: item.symbol, economics: Object.freeze({
    tickSize: Number(economics.tickSize), tickValue: Number(economics.tickValue),
    contractSize: Number(economics.contractSize), baseCurrency: economics.baseCurrency.trim().toUpperCase(),
    quoteCurrency: economics.quoteCurrency.trim().toUpperCase(), accountCurrency: economics.accountCurrency.trim().toUpperCase()
  }) };
}

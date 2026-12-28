// ===============================================
// File: src/constants/instruments.js
// Purpose: Canonical allowlist of supported market symbols.
// ===============================================
export const INSTRUMENTS = Object.freeze(['EURUSD', 'GBPUSD', 'XAUUSD']);
export const isSupportedInstrument = (symbol) => INSTRUMENTS.includes(String(symbol).toUpperCase());

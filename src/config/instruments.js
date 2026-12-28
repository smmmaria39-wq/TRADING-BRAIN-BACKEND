// ===============================================
// File: src/config/instruments.js
// Purpose: Canonical instrument configuration shared by ingestion and analysis.
// ===============================================
import { INSTRUMENTS } from '../constants/instruments.js';
export const INSTRUMENT_CONFIG = Object.freeze(Object.fromEntries(INSTRUMENTS.map(symbol => [symbol, Object.freeze({ symbol, enabled: true })])));
export function getInstrumentConfig(symbol) { const key = String(symbol || '').toUpperCase(); const item = INSTRUMENT_CONFIG[key]; if (!item) throw new Error(`Unsupported instrument: ${key}`); return item; }
export function getEnabledInstruments() { return Object.values(INSTRUMENT_CONFIG).filter(item => item.enabled).map(item => item.symbol); }

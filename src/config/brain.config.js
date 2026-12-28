// ===============================================
// File: src/config/brain.config.js
// Purpose: Central typed PAPER-mode, timeframe and simulation configuration.
// ===============================================
import { environment } from './environment.js';
import { REQUIRED_TIMEFRAMES } from '../constants/timeframes.js';
import { getEnabledInstruments } from './instruments.js';
export const BRAIN_CONFIG = Object.freeze({
  mode: 'PAPER', timeframes: Object.freeze([...REQUIRED_TIMEFRAMES]),
  configuredTimeframes: Object.freeze([...environment.defaultTimeframes]),
  instruments: Object.freeze(getEnabledInstruments()),
  analysisTrigger: 'NEWLY_CLOSED_M5_CANDLE',
  requireLatestCompletedM15: true,
  maxActiveCandidatesPerInstrument: 1,
  simulationOnly: true,
  // No undocumented indicator periods, strategy thresholds, confidence weights,
  // spread limits, slippage or fill assumptions are supplied here.
  thresholds: Object.freeze({}), simulationAssumptions: Object.freeze({})
});

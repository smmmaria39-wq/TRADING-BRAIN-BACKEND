// ===============================================
// File: src/config/brain.config.js
// Purpose: Central PAPER-only strategy, confidence and simulation configuration.
// ===============================================
import { environment } from './environment.js';
import { REQUIRED_TIMEFRAMES } from '../constants/timeframes.js';
import { getEnabledInstruments } from './instruments.js';

function optionalNumber(name, { min = -Infinity, max = Infinity } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a finite number between ${min} and ${max}.`);
  }
  return value;
}

function parseWeights() {
  const raw = process.env.BRAIN_CONFIDENCE_WEIGHTS;
  if (!raw) return Object.freeze({});
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error('BRAIN_CONFIDENCE_WEIGHTS must be valid JSON.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      Object.values(parsed).length === 0 ||
      Object.values(parsed).some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error('BRAIN_CONFIDENCE_WEIGHTS must be a non-empty object of non-negative numeric weights.');
  }
  return Object.freeze({ ...parsed });
}

const confidenceWeights = parseWeights();
const minimumConfidence = optionalNumber('BRAIN_MINIMUM_CONFIDENCE', { min: 0, max: 100 });
const initialVirtualBalance = optionalNumber('PAPER_INITIAL_BALANCE', { min: Number.MIN_VALUE });

export const BRAIN_CONFIG = Object.freeze({
  mode: 'PAPER',
  timeframes: Object.freeze([...REQUIRED_TIMEFRAMES]),
  configuredTimeframes: Object.freeze([...environment.defaultTimeframes]),
  instruments: Object.freeze(getEnabledInstruments()),
  analysisTrigger: 'NEWLY_CLOSED_M5_CANDLE',
  requireLatestCompletedM15: true,
  maxActiveCandidatesPerInstrument: 1,
  simulationOnly: true,
  confidence: Object.freeze({
    calculationVersion: process.env.BRAIN_CONFIDENCE_VERSION || null,
    minimumConfidence,
    weights: confidenceWeights
  }),
  simulation: Object.freeze({
    initialVirtualBalance,
    spread: optionalNumber('PAPER_SPREAD_PRICE', { min: 0 }),
    slippage: optionalNumber('PAPER_SLIPPAGE_PRICE', { min: 0 }),
    maximumSpread: optionalNumber('PAPER_MAX_SPREAD_PRICE', { min: 0 }),
    maximumSlippage: optionalNumber('PAPER_MAX_SLIPPAGE_PRICE', { min: 0 })
  }),
  // Strategy-specific thresholds and trade-plan rules must be supplied explicitly.
  strategy: Object.freeze({
    minimumAgreement: optionalNumber('BRAIN_MINIMUM_STRATEGY_AGREEMENT', { min: 1 }),
    minimumCandlesM5: optionalNumber('BRAIN_MINIMUM_CANDLES_M5', { min: 2 }),
    minimumCandlesM15: optionalNumber('BRAIN_MINIMUM_CANDLES_M15', { min: 2 })
  }),
  get configured() {
    return Number.isFinite(minimumConfidence) && Object.keys(confidenceWeights).length > 0 &&
      Boolean(process.env.BRAIN_CONFIDENCE_VERSION) && Number.isFinite(initialVirtualBalance);
  }
});

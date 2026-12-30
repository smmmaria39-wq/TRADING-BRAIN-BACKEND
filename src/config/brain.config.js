
// ===============================================
// File: src/config/brain.config.js
// Purpose: Versioned, validated PAPER-only parameters.
// ===============================================

import { environment } from './environment.js';
import { REQUIRED_TIMEFRAMES } from '../constants/timeframes.js';
import { getEnabledInstruments } from './instruments.js';

export const PAPER_CONFIG_VERSION = '1.0';

export const CONFIDENCE_WEIGHTS = Object.freeze({
  strategy: 0.25,
  trend: 0.20,
  momentum: 0.15,
  marketStructure: 0.15,
  priceAction: 0.10,
  volatility: 0.05,
  multiTimeframe: 0.10
});

export const MAXIMUM_STOP_DISTANCE_BY_INSTRUMENT = Object.freeze({
  ...environment.maximumStopDistanceByInstrument
});

export const PAPER_CONFIG = Object.freeze({
  mode: 'PAPER',
  version: PAPER_CONFIG_VERSION,

  confidence: Object.freeze({
    weights: CONFIDENCE_WEIGHTS,

    thresholds: Object.freeze({
      overall: 75,
      strategy: 70,
      trend: 60,
      momentum: 55,
      marketStructure: 60,
      priceAction: 55,
      multiTimeframe: 70
    })
  }),

  risk: Object.freeze({
    riskPerPosition: 0.005,
    maxOpenPositions: 3,
    maxDailyDrawdown: 0.02,
    maxAggregateOpenRisk: 0.015,
    maxRiskPerInstrument: 0.005,
    maxTotalMarginUsage: 0.20,
    maxInstrumentMarginUsage: 0.10,
    minimumRewardRisk: 1.5,

    maximumStopDistanceByInstrument:
      MAXIMUM_STOP_DISTANCE_BY_INSTRUMENT
  }),

  freshness: Object.freeze({
    maxCompletedBarsOld: 2
  }),

  execution: Object.freeze({
    fallback: Object.freeze({
      majorForex: Object.freeze({
        maxSpreadPips: 1.5,
        slippagePips: 0.3
      }),

      minorForex: Object.freeze({
        maxSpreadPips: 2.5,
        slippagePips: 0.5
      }),

      gold: Object.freeze({
        maxSpreadPoints: 30,
        slippagePoints: 5
      })
    }),

    commissionByInstrument: Object.freeze({}),
    swapByInstrument: Object.freeze({})
  }),

  enabledInstruments: Object.freeze(getEnabledInstruments()),
  timeframes: Object.freeze([...REQUIRED_TIMEFRAMES]),
  simulationOnly: true
});

export const LIVE_CONFIG = Object.freeze({
  mode: 'LIVE',
  enabled: false
});

// ===============================================
// CONFIGURATION VALIDATION
// ===============================================

export function validateBrainConfig(config = PAPER_CONFIG) {
  if (
    config?.mode !== 'PAPER' ||
    config?.simulationOnly !== true
  ) {
    throw new Error(
      'Only isolated PAPER_CONFIG is supported.'
    );
  }

  const weights = config.confidence?.weights || {};
  const weightTotal = Object.values(weights)
    .reduce((total, value) => total + value, 0);

  if (Math.abs(weightTotal - 1) > 1e-9) {
    throw new Error(
      'Confidence weights must total exactly 1.'
    );
  }

  const requiredWeights = [
    'strategy',
    'trend',
    'momentum',
    'marketStructure',
    'priceAction',
    'volatility',
    'multiTimeframe'
  ];

  for (const key of requiredWeights) {
    if (
      !Number.isFinite(weights[key]) ||
      weights[key] <= 0
    ) {
      throw new Error(
        `Invalid confidence weight: ${key}`
      );
    }
  }

  const risk = config.risk || {};

  const riskFractions = [
    'riskPerPosition',
    'maxDailyDrawdown',
    'maxAggregateOpenRisk',
    'maxRiskPerInstrument',
    'maxTotalMarginUsage',
    'maxInstrumentMarginUsage'
  ];

  for (const key of riskFractions) {
    if (
      !Number.isFinite(risk[key]) ||
      risk[key] <= 0 ||
      risk[key] >= 1
    ) {
      throw new Error(
        `Invalid PAPER risk parameter: ${key}`
      );
    }
  }

  if (
    !Number.isInteger(risk.maxOpenPositions) ||
    risk.maxOpenPositions !== 3
  ) {
    throw new Error(
      'PAPER maxOpenPositions must be 3.'
    );
  }

  if (
    risk.riskPerPosition > 0.005 ||
    risk.maxDailyDrawdown > 0.02 ||
    risk.maxAggregateOpenRisk > 0.015 ||
    risk.maxRiskPerInstrument > 0.005 ||
    risk.maxTotalMarginUsage > 0.20 ||
    risk.maxInstrumentMarginUsage > 0.10
  ) {
    throw new Error(
      'PAPER risk configuration exceeds the approved baseline.'
    );
  }

  if (
    !Number.isFinite(risk.minimumRewardRisk) ||
    risk.minimumRewardRisk < 1.5
  ) {
    throw new Error(
      'Minimum reward-to-risk must be at least 1.5.'
    );
  }

  const instruments = config.enabledInstruments || [];

  for (const symbol of instruments) {
    const distance =
      risk.maximumStopDistanceByInstrument?.[symbol];

    if (!Number.isFinite(distance) || distance <= 0) {
      throw new Error(
        `maximumStopDistance for ${symbol} must be explicitly configured as a positive price distance.`
      );
    }
  }

  if (LIVE_CONFIG.enabled !== false) {
    throw new Error(
      'LIVE execution must remain disabled.'
    );
  }

  return true;
}

validateBrainConfig();

export const BRAIN_CONFIG = Object.freeze({
  mode: 'PAPER',

  timeframes: PAPER_CONFIG.timeframes,

  configuredTimeframes: Object.freeze([
    ...environment.defaultTimeframes
  ]),

  instruments: PAPER_CONFIG.enabledInstruments,

  analysisTrigger: 'NEWLY_CLOSED_M5_CANDLE',

  requireLatestCompletedM15: true,

  maxActiveCandidatesPerInstrument: 1,

  simulationOnly: true,

  configVersion: PAPER_CONFIG_VERSION,

  confidence: PAPER_CONFIG.confidence,

  risk: PAPER_CONFIG.risk,

  execution: PAPER_CONFIG.execution,

  freshness: PAPER_CONFIG.freshness
});

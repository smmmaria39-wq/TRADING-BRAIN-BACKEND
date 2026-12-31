
// ===============================================
// File: src/config/brain.config.js
// Purpose: Versioned mode profiles; no DEMO/LIVE risk values are inferred.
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

// DEMO and LIVE intentionally do not inherit PAPER sizing, thresholds or
// execution assumptions. Until approved broker-specific policy is supplied,
// these profiles identify the selected mode but remain policy-blocked.
export const DEMO_CONFIG = Object.freeze({
  mode: 'DEMO',
  version: '1.0',
  enabled: environment.demoExecutionEnabled,
  policyConfigured: false,
  readinessRequired: true,
  simulationOnly: false,
  blockingReason: 'DEMO_RISK_POLICY_NOT_CONFIGURED'
});

export const LIVE_CONFIG = Object.freeze({
  mode: 'LIVE',
  version: '1.0',
  enabled: environment.liveExecutionEnabled,
  policyConfigured: false,
  readinessRequired: true,
  simulationOnly: false,
  blockingReason: 'LIVE_RISK_POLICY_NOT_CONFIGURED'
});

export function getBrainConfigForMode(mode = environment.defaultMode) {
  const normalized = String(mode || '').trim().toUpperCase();
  if (normalized === 'PAPER') return PAPER_CONFIG;
  if (normalized === 'DEMO') return DEMO_CONFIG;
  if (normalized === 'LIVE') return LIVE_CONFIG;
  throw new Error('Runtime mode must be PAPER, DEMO or LIVE.');
}

export function getModeReadiness(mode = environment.defaultMode) {
  const config = getBrainConfigForMode(mode);
  if (config.mode === 'PAPER') {
    try { validateBrainConfig(config); return { mode: 'PAPER', ready: true, executionEnabled: environment.paperExecutionEnabled, reason: null }; }
    catch (error) { return { mode: 'PAPER', ready: false, executionEnabled: false, reason: error.message, code: error.code || 'PAPER_CONFIG_INVALID' }; }
  }
  if (!config.enabled) return { mode: config.mode, ready: false, executionEnabled: false, reason: `${config.mode}_EXECUTION_DISABLED` };
  return { mode: config.mode, ready: false, executionEnabled: false, reason: config.blockingReason };
}

// ===============================================
// CONFIGURATION VALIDATION
// ===============================================

export function validateBrainConfig(config = PAPER_CONFIG) {
  if (!config || !['PAPER', 'DEMO', 'LIVE'].includes(config.mode)) {
    throw new Error('Brain configuration mode must be PAPER, DEMO or LIVE.');
  }
  if (config.mode !== 'PAPER') {
    if (config.policyConfigured !== true) {
      throw Object.assign(new Error(`${config.mode} risk policy is not configured; trading must remain blocked.`), { code: 'MODE_POLICY_NOT_CONFIGURED', mode: config.mode });
    }
    const policy = config.risk;
    const confidence = config.confidence;
    if (!policy || !confidence || !confidence.weights || !confidence.thresholds) {
      throw Object.assign(new Error(`${config.mode} confidence and risk policy are incomplete.`), { code: 'MODE_POLICY_INCOMPLETE', mode: config.mode });
    }
    const weights = Object.values(confidence.weights);
    if (!weights.length || weights.some(value => !Number.isFinite(value) || value < 0) || Math.abs(weights.reduce((sum, value) => sum + value, 0) - 1) > 1e-9) {
      throw Object.assign(new Error(`${config.mode} confidence weights must be finite and total 1.`), { code: 'MODE_CONFIDENCE_INVALID', mode: config.mode });
    }
    for (const key of ['riskPerPosition', 'maxDailyDrawdown', 'maxAggregateOpenRisk', 'maxRiskPerInstrument', 'maxTotalMarginUsage', 'maxInstrumentMarginUsage']) {
      if (!Number.isFinite(policy[key]) || policy[key] <= 0 || policy[key] >= 1) {
        throw Object.assign(new Error(`${config.mode} risk policy requires a valid ${key}.`), { code: 'MODE_RISK_POLICY_INVALID', mode: config.mode, field: key });
      }
    }
    if (!Number.isFinite(policy.minimumRewardRisk) || policy.minimumRewardRisk <= 0) {
      throw Object.assign(new Error(`${config.mode} minimumRewardRisk must be positive.`), { code: 'MODE_REWARD_RISK_INVALID', mode: config.mode });
    }
    if (!Number.isInteger(policy.maxOpenPositions) || policy.maxOpenPositions < 1) {
      throw Object.assign(new Error(`${config.mode} maxOpenPositions must be a positive integer.`), { code: 'MODE_POSITION_LIMIT_INVALID', mode: config.mode });
    }
    const symbols = config.enabledInstruments || [];
    for (const symbol of symbols) {
      const economics = config.instrumentEconomicsBySymbol?.[symbol];
      if (!economics || !['tickSize', 'tickValue', 'contractSize'].every(key => Number.isFinite(economics[key]) && economics[key] > 0)) {
        throw Object.assign(new Error(`${config.mode} instrument economics are missing or invalid for ${symbol}.`), { code: 'MODE_INSTRUMENT_ECONOMICS_MISSING', mode: config.mode, symbol });
      }
    }
    return true;
  }
  if (config.simulationOnly !== true) throw new Error('PAPER configuration must remain simulation-only.');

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

  return true;
}

export const BRAIN_CONFIG = Object.freeze({
  mode: environment.defaultMode,
  timeframes: Object.freeze([...REQUIRED_TIMEFRAMES]),
  configuredTimeframes: Object.freeze([...environment.defaultTimeframes]),
  instruments: Object.freeze(getEnabledInstruments()),
  analysisTrigger: 'NEWLY_CLOSED_M5_CANDLE',
  requireLatestCompletedM15: true,
  maxActiveCandidatesPerInstrument: 1,
  simulationOnly: environment.defaultMode === 'PAPER',
  configVersion: environment.defaultMode === 'PAPER' ? PAPER_CONFIG_VERSION : `${environment.defaultMode}-1.0`,
  selectedModeProfile: getBrainConfigForMode(environment.defaultMode),
  ...(environment.defaultMode === 'PAPER' ? { confidence: PAPER_CONFIG.confidence, risk: PAPER_CONFIG.risk, execution: PAPER_CONFIG.execution, freshness: PAPER_CONFIG.freshness } : {})
});

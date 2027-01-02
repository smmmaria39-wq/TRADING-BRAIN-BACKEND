// ===============================================
// File: src/config/broker-policy.js
// Purpose: Risk policy for broker execution.
//          DEMO has defaults. LIVE has none: every value must be set.
// ===============================================

const DEMO_DEFAULTS = Object.freeze({
  RISK_PER_TRADE: 0.005,
  MAX_DAILY_LOSS: 0.02,
  MAX_TOTAL_RISK: 0.015,
  MAX_OPEN_POSITIONS: 3,
  MAX_TOTAL_MARGIN: 0.20,
  MAX_SYMBOL_MARGIN: 0.10,
  MAX_STOP_DISTANCE_EURUSD: 0.005,
  MAX_STOP_DISTANCE_GBPUSD: 0.006,
  MAX_STOP_DISTANCE_XAUUSD: 15
});

const CEILINGS = Object.freeze({
  RISK_PER_TRADE: 0.02,
  MAX_DAILY_LOSS: 0.10,
  MAX_TOTAL_RISK: 0.06,
  MAX_OPEN_POSITIONS: 10,
  MAX_TOTAL_MARGIN: 0.50,
  MAX_SYMBOL_MARGIN: 0.50
});

// Account-size tiers, in whole currency units (dollars, not cents).
// Risk per trade and daily loss never grow; only exposure widens with equity.
export const TIERS = Object.freeze([
  Object.freeze({ name: 'MICRO', from: 0, maxOpenPositions: 1, maxTotalRisk: 0.005, maxTotalMargin: 0.10 }),
  Object.freeze({ name: 'SMALL', from: 50, maxOpenPositions: 2, maxTotalRisk: 0.01, maxTotalMargin: 0.15 }),
  Object.freeze({ name: 'STANDARD', from: 1000, maxOpenPositions: 3, maxTotalRisk: 0.015, maxTotalMargin: 0.20 })
]);

// Cent accounts report cents: 1000 USC is a $10 account.
const CENT_CURRENCIES = new Set(['USC', 'EUC']);

export function tierFor(account) {
  const equity = Number(account?.equity) / (CENT_CURRENCIES.has(String(account?.currency).toUpperCase()) ? 100 : 1);
  return [...TIERS].reverse().find(tier => equity >= tier.from) || TIERS[0];
}

function tieredPolicy() {
  return Object.freeze({
    configured: true,
    problems: [],
    tiered: true,
    limitsFor(account) {
      const tier = tierFor(account);
      return {
        tier: tier.name,
        riskPerTrade: 0.005,
        maxDailyLoss: 0.02,
        maxTotalRisk: tier.maxTotalRisk,
        maxOpenPositions: tier.maxOpenPositions,
        maxTotalMargin: tier.maxTotalMargin,
        maxSymbolMargin: 0.10,
        maxStopDistance: { EURUSD: 0.0025, GBPUSD: 0.003, XAUUSD: 15 }
      };
    }
  });
}

export function loadBrokerPolicy(mode, env = process.env) {
  if (!['DEMO', 'LIVE'].includes(mode)) {
    return Object.freeze({ configured: false, problems: ['NOT_A_BROKER_MODE'] });
  }

  // Choosing TIERED is the explicit LIVE configuration; other limit values are ignored.
  if (String(env[`${mode}_RISK_PROFILE`] ?? '').trim().toUpperCase() === 'TIERED') {
    return tieredPolicy();
  }

  const values = {};
  const problems = [];

  for (const key of Object.keys(DEMO_DEFAULTS)) {
    const name = `${mode}_${key}`;
    const raw = String(env[name] ?? '').trim();
    const value = raw ? Number(raw) : mode === 'DEMO' ? DEMO_DEFAULTS[key] : NaN;

    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      (CEILINGS[key] !== undefined && value > CEILINGS[key]) ||
      (key === 'MAX_OPEN_POSITIONS' && !Number.isInteger(value))
    ) {
      problems.push(name);
    }

    values[key] = value;
  }

  return Object.freeze({
    configured: problems.length === 0,
    problems,
    riskPerTrade: values.RISK_PER_TRADE,
    maxDailyLoss: values.MAX_DAILY_LOSS,
    maxTotalRisk: values.MAX_TOTAL_RISK,
    maxOpenPositions: values.MAX_OPEN_POSITIONS,
    maxTotalMargin: values.MAX_TOTAL_MARGIN,
    maxSymbolMargin: values.MAX_SYMBOL_MARGIN,
    maxStopDistance: Object.freeze({
      EURUSD: values.MAX_STOP_DISTANCE_EURUSD,
      GBPUSD: values.MAX_STOP_DISTANCE_GBPUSD,
      XAUUSD: values.MAX_STOP_DISTANCE_XAUUSD
    })
  });
}

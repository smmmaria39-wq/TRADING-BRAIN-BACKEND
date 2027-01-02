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

export function loadBrokerPolicy(mode, env = process.env) {
  if (!['DEMO', 'LIVE'].includes(mode)) {
    return Object.freeze({ configured: false, problems: ['NOT_A_BROKER_MODE'] });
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

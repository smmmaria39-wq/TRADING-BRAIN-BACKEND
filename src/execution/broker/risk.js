// ===============================================
// File: src/execution/broker/risk.js
// Purpose: Risk approval and position sizing from broker-reported values.
//          Anything missing or unknown blocks the trade.
// ===============================================

const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const block = (...reasons) => ({ allowed: false, reasons });
const floorTo = (value, step) => Number((Math.floor(value / step + 1e-9) * step).toFixed(8));

export function evaluateRisk({ policy, symbol, stopDistance, account, dayStartEquity, metadata, reserved = [] }) {
  const equity = Number(account?.equity);
  if (!positive(equity) || !positive(dayStartEquity)) return block('ACCOUNT_EQUITY_UNAVAILABLE');
  if ((dayStartEquity - equity) / dayStartEquity >= policy.maxDailyLoss) return block('DAILY_LOSS_LIMIT');
  if ((account.pendingOrders || []).length) return block('PENDING_ORDERS_PRESENT');

  const meta = metadata?.[symbol];
  if (!meta || !['tickSize', 'tickValuePerLot', 'volumeMin', 'volumeMax', 'volumeStep', 'point', 'marginPerLot'].every(key => positive(meta[key]))) {
    return block('SYMBOL_METADATA_INCOMPLETE');
  }

  let openRisk = 0;
  const openSymbols = [];

  for (const position of account.positions || []) {
    const info = metadata?.[position.symbol];
    if (!info) return block('POSITION_ON_UNSUPPORTED_SYMBOL');
    if (!positive(position.stopLoss)) return block('POSITION_WITHOUT_STOP_LOSS');
    const adverse = Number(position.type) === 0
      ? Number(position.priceOpen) - Number(position.stopLoss)
      : Number(position.stopLoss) - Number(position.priceOpen);
    const risk = Math.max(0, adverse) / info.tickSize * info.tickValuePerLot * Number(position.volume);
    if (!Number.isFinite(risk)) return block('POSITION_RISK_UNKNOWN');
    openRisk += risk;
    openSymbols.push(position.symbol);
  }

  // Commands sent to the broker that the latest snapshot does not show yet.
  let reservedMargin = 0;
  for (const command of reserved) {
    openRisk += Number(command.riskAmount || 0);
    reservedMargin += Number(command.marginUsed || 0);
    openSymbols.push(command.symbol);
  }

  if (openSymbols.includes(symbol)) return block('SYMBOL_ALREADY_HAS_A_TRADE');
  if (openSymbols.length >= policy.maxOpenPositions) return block('MAX_OPEN_POSITIONS');
  if (stopDistance > policy.maxStopDistance[symbol]) return block('STOP_DISTANCE_TOO_WIDE');
  if (stopDistance < Number(meta.stopsLevel || 0) * meta.point) return block('STOP_INSIDE_BROKER_STOPS_LEVEL');

  const budget = Math.min(equity * policy.riskPerTrade, equity * policy.maxTotalRisk - openRisk);
  if (!(budget > 0)) return block('TOTAL_OPEN_RISK_LIMIT');

  const marginRoom = Math.min(
    equity * policy.maxSymbolMargin,
    equity * policy.maxTotalMargin - Number(account.margin || 0) - reservedMargin,
    Number(account.freeMargin) - reservedMargin
  );
  if (!(marginRoom > 0)) return block('MARGIN_LIMIT');

  const lossPerLot = stopDistance / meta.tickSize * meta.tickValuePerLot;
  const volume = floorTo(
    Math.min(budget / lossPerLot, marginRoom / meta.marginPerLot, meta.volumeMax),
    meta.volumeStep
  );

  if (!(volume >= meta.volumeMin)) return block('MINIMUM_LOT_EXCEEDS_RISK_OR_MARGIN');

  return {
    allowed: true,
    reasons: [],
    volume,
    riskAmount: volume * lossPerLot,
    marginUsed: volume * meta.marginPerLot
  };
}

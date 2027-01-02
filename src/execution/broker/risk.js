// ===============================================
// File: src/execution/broker/risk.js
// Purpose: Risk approval and position sizing from broker-reported values.
//          Anything missing or unknown blocks the trade.
// ===============================================

const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const block = (...reasons) => ({ allowed: false, reasons });
const floorTo = (value, step) => Number((Math.floor(value / step + 1e-9) * step).toFixed(8));

export function evaluateRisk({ policy, symbol, stopDistance, account, dayStartEquity, metadata, reserved = [] }) {
  // Tiered policies are recalculated from current equity on every decision.
  const limits = policy.tiered ? policy.limitsFor(account) : policy;
  const equity = Number(account?.equity);
  if (!positive(equity) || !positive(dayStartEquity)) return block('ACCOUNT_EQUITY_UNAVAILABLE');
  if ((dayStartEquity - equity) / dayStartEquity >= limits.maxDailyLoss) return block('DAILY_LOSS_LIMIT');
  if (!Array.isArray(account.positions) || !Array.isArray(account.pendingOrders)) return block('BROKER_POSITION_OR_ORDER_SNAPSHOT_UNAVAILABLE');
  if (account.pendingOrders.length) return block('PENDING_ORDERS_PRESENT');
  if (!positive(stopDistance)) return block('STOP_DISTANCE_INVALID');

  const meta = metadata?.[symbol];
  if (!meta || !['tickSize', 'tickValuePerLot', 'volumeMin', 'volumeMax', 'volumeStep', 'point', 'marginPerLot'].every(key => positive(meta[key]))) {
    return block('SYMBOL_METADATA_INCOMPLETE');
  }

  let openRisk = 0;
  const openSymbols = [];

  for (const position of account.positions) {
    if (!position || typeof position !== 'object' || Array.isArray(position)) return block('POSITION_SNAPSHOT_INVALID');
    const symbol = String(position.symbol || '').toUpperCase();
    const info = metadata?.[symbol];
    if (!info) return block('POSITION_ON_UNSUPPORTED_SYMBOL');
    const type = Number(position.type);
    if (type !== 0 && type !== 1) return block('POSITION_TYPE_INVALID');
    const entry = Number(position.priceOpen);
    const stop = Number(position.stopLoss);
    const volume = Number(position.volume);
    if (!positive(stop)) return block('POSITION_WITHOUT_STOP_LOSS');
    if (!positive(entry) || !positive(volume)) return block('POSITION_RISK_UNKNOWN');
    // A BUY stop must be below entry; a SELL stop must be above entry.
    // Wrong-side stops cannot be treated as zero risk: that would understate exposure.
    const directionValid = type === 0 ? stop < entry : stop > entry;
    if (!directionValid) return block('POSITION_STOP_LOSS_DIRECTION_INVALID');
    const adverse = type === 0 ? entry - stop : stop - entry;
    const risk = adverse / info.tickSize * info.tickValuePerLot * volume;
    if (!Number.isFinite(risk) || risk < 0) return block('POSITION_RISK_UNKNOWN');
    openRisk += risk;
    openSymbols.push(symbol);
  }

  // Commands sent to the broker that the latest snapshot does not show yet.
  let reservedMargin = 0;
  if (!Array.isArray(reserved)) return block('RESERVED_COMMANDS_INVALID');
  for (const command of reserved) {
    const riskAmount = Number(command?.riskAmount);
    const marginUsed = Number(command?.marginUsed);
    if (!positive(riskAmount) || !positive(marginUsed)) return block('RESERVED_COMMAND_RISK_UNKNOWN');
    openRisk += riskAmount;
    reservedMargin += marginUsed;
    if (command?.symbol) openSymbols.push(String(command.symbol).toUpperCase());
  }

  symbol = String(symbol || '').toUpperCase();
  if (openSymbols.includes(symbol)) return block('SYMBOL_ALREADY_HAS_A_TRADE');
  if (openSymbols.length >= limits.maxOpenPositions) return block('MAX_OPEN_POSITIONS');
  if (stopDistance > limits.maxStopDistance[symbol]) return block('STOP_DISTANCE_TOO_WIDE');
  if (stopDistance < Number(meta.stopsLevel || 0) * meta.point) return block('STOP_INSIDE_BROKER_STOPS_LEVEL');

  const budget = Math.min(equity * limits.riskPerTrade, equity * limits.maxTotalRisk - openRisk);
  if (!(budget > 0)) return block('TOTAL_OPEN_RISK_LIMIT');

  const marginRoom = Math.min(
    equity * limits.maxSymbolMargin,
    equity * limits.maxTotalMargin - Number(account.margin || 0) - reservedMargin,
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

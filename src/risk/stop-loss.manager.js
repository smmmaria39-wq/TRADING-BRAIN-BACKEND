// ===============================================
// File: src/risk/stop-loss.manager.js
// Purpose: Validate protective levels against broker tick/stop/freeze rules.
// ===============================================
export class StopLossManager {
  constructor({ maximumStopDistanceByInstrument, maximumStopDistance } = {}) {
    maximumStopDistanceByInstrument ??= Number.isFinite(maximumStopDistance) && maximumStopDistance > 0 ? { '*': maximumStopDistance } : null;
    if (!maximumStopDistanceByInstrument || typeof maximumStopDistanceByInstrument !== 'object' || Array.isArray(maximumStopDistanceByInstrument)) throw new Error('Per-instrument maximum stop distances must be configured.');
    for (const [symbol, distance] of Object.entries(maximumStopDistanceByInstrument)) {
      if (!symbol.trim() || !Number.isFinite(distance) || distance <= 0) throw new Error(`Maximum stop distance for ${symbol || 'unknown symbol'} must be a positive finite number.`);
    }
    this.maximumByInstrument = Object.freeze(Object.fromEntries(Object.entries(maximumStopDistanceByInstrument).map(([symbol, distance]) => [symbol.toUpperCase(), distance])));
  }
  validate({ symbol, direction, entryPrice, stopLoss, takeProfit, instrument = {}, orderType } = {}) {
    const entry = Number(entryPrice), stop = Number(stopLoss), target = takeProfit == null ? null : Number(takeProfit);
    const key = String(symbol || '').toUpperCase();
    const maximum = this.maximumByInstrument[key] ?? this.maximumByInstrument['*'];
    const reasons = [];
    if (!Number.isFinite(maximum) || maximum <= 0) return { valid: false, reasons: ['MAXIMUM_STOP_DISTANCE_NOT_CONFIGURED'] };
    if (!['LONG', 'SHORT'].includes(direction) || ![entry, stop].every(Number.isFinite) || entry <= 0 || stop <= 0) return { valid: false, reasons: ['INVALID_STOP_LOSS_PARAMETERS'] };
    const distance = Math.abs(entry - stop);
    const correctSide = direction === 'LONG' ? stop < entry : stop > entry;
    if (!correctSide) reasons.push('STOP_ON_WRONG_SIDE');
    if (distance === 0 || distance > maximum) reasons.push('STOP_DISTANCE_OUT_OF_RANGE');

    const tickSize = instrument.tickSize == null ? null : Number(instrument.tickSize);
    const stopsLevel = instrument.stopsLevel == null ? null : Number(instrument.stopsLevel);
    const freezeLevel = instrument.freezeLevel == null ? null : Number(instrument.freezeLevel);
    const point = instrument.point == null ? tickSize : Number(instrument.point);
    if (tickSize !== null) {
      if (!Number.isFinite(tickSize) || tickSize <= 0) reasons.push('INVALID_TICK_SIZE');
      else if (Math.abs(entry / tickSize - Math.round(entry / tickSize)) > 1e-7 || Math.abs(stop / tickSize - Math.round(stop / tickSize)) > 1e-7) reasons.push('PRICE_NOT_TICK_ALIGNED');
    }
    if (stopsLevel !== null || freezeLevel !== null) {
      if (!Number.isFinite(point) || point <= 0) reasons.push('BROKER_POINT_UNAVAILABLE');
      else {
        if (stopsLevel !== null && (!Number.isFinite(stopsLevel) || stopsLevel < 0 || distance < stopsLevel * point)) reasons.push('BROKER_STOPS_LEVEL_VIOLATION');
        if (freezeLevel !== null && (!Number.isFinite(freezeLevel) || freezeLevel < 0 || distance < freezeLevel * point)) reasons.push('BROKER_FREEZE_LEVEL_VIOLATION');
      }
    }
    if (target !== null) {
      if (!Number.isFinite(target) || target <= 0) reasons.push('INVALID_TAKE_PROFIT');
      else if (direction === 'LONG' ? target <= entry : target >= entry) reasons.push('TAKE_PROFIT_ON_WRONG_SIDE');
      else if (tickSize && Math.abs(target / tickSize - Math.round(target / tickSize)) > 1e-7) reasons.push('TAKE_PROFIT_NOT_TICK_ALIGNED');
    }
    if (orderType && (!Array.isArray(instrument.allowedOrderTypes) || !instrument.allowedOrderTypes.includes(orderType))) reasons.push('ORDER_TYPE_NOT_ALLOWED');
    if (instrument.minimumStopDistance !== undefined) {
      const minimum = Number(instrument.minimumStopDistance);
      if (!Number.isFinite(minimum) || minimum < 0 || distance < minimum) reasons.push('STOP_DISTANCE_BELOW_MINIMUM');
    }
    return { valid: reasons.length === 0, symbol: key, direction, entryPrice: entry, stopLoss: stop, takeProfit: target, distance, maximumStopDistance: maximum, brokerConstraints: { tickSize, stopsLevel, freezeLevel, orderType }, reasons };
  }
}
export default StopLossManager;

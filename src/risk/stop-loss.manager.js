
// ===============================================
// File: src/risk/stop-loss.manager.js
// Purpose: Validate protective levels for PAPER positions.
// ===============================================

export class StopLossManager {
  constructor({ maximumStopDistanceByInstrument } = {}) {
    if (
      !maximumStopDistanceByInstrument ||
      typeof maximumStopDistanceByInstrument !== 'object'
    ) {
      throw new Error(
        'Per-instrument maximum stop distances must be configured.'
      );
    }

    this.maximumByInstrument = Object.freeze({
      ...maximumStopDistanceByInstrument
    });
  }

  validate({
    symbol,
    direction,
    entryPrice,
    stopLoss
  } = {}) {
    const entry = Number(entryPrice);
    const stop = Number(stopLoss);
    const maximum = Number(this.maximumByInstrument[symbol]);

    const reasons = [];

    if (!Number.isFinite(maximum) || maximum <= 0) {
      return {
        valid: false,
        reasons: ['MAXIMUM_STOP_DISTANCE_NOT_CONFIGURED']
      };
    }

    if (
      !['LONG', 'SHORT'].includes(direction) ||
      !Number.isFinite(entry) ||
      !Number.isFinite(stop) ||
      entry <= 0 ||
      stop <= 0
    ) {
      return {
        valid: false,
        reasons: ['INVALID_STOP_LOSS_PARAMETERS']
      };
    }

    const distance = Math.abs(entry - stop);

    const correctSide =
      direction === 'LONG'
        ? stop < entry
        : stop > entry;

    if (!correctSide) {
      reasons.push('STOP_ON_WRONG_SIDE');
    }

    if (distance === 0 || distance > maximum) {
      reasons.push('STOP_DISTANCE_OUT_OF_RANGE');
    }

    return {
      valid: reasons.length === 0,
      symbol,
      direction,
      entryPrice: entry,
      stopLoss: stop,
      distance,
      maximumStopDistance: maximum,
      reasons
    };
  }
}

export default StopLossManager;

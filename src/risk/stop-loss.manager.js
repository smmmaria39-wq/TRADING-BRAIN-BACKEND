// ===============================================
// File: src/risk/stop-loss.manager.js
// Purpose: Validate configured protective levels for virtual positions without placing broker orders.
// ===============================================


export class StopLossManager {
  constructor({ maximumStopDistance } = {}) { if (!Number.isFinite(maximumStopDistance) || maximumStopDistance <= 0) throw new Error('maximumStopDistance must be explicitly configured as a positive price distance.'); this.maximum = maximumStopDistance; }
  validate({ direction, entryPrice, stopLoss } = {}) {
    const entry=Number(entryPrice), stop=Number(stopLoss); if (!['LONG','SHORT'].includes(direction) || !Number.isFinite(entry) || !Number.isFinite(stop) || entry<=0 || stop<=0) throw new Error('Valid direction, entryPrice and stopLoss are required.');
    const distance=Math.abs(entry-stop); const correctSide=direction==='LONG'?stop<entry:stop>entry; const reasons=[]; if (!correctSide) reasons.push('STOP_ON_WRONG_SIDE'); if (distance===0 || distance>this.maximum) reasons.push('STOP_DISTANCE_OUT_OF_RANGE');
    return { valid: reasons.length===0, direction, entryPrice:entry, stopLoss:stop, distance, reasons };
  }
}
export default StopLossManager;

// ===============================================
// File: src/risk/lot-size.manager.js
// Purpose: Calculate virtual paper-position size from explicitly configured risk and contract assumptions only.
// ===============================================


export class LotSizeManager {
  constructor({ riskFraction, unitsPerLot, minimumSize, maximumSize, sizeStep } = {}) {
    if (!Number.isFinite(riskFraction) || riskFraction<=0 || riskFraction>=1) throw new Error('riskFraction must be explicitly configured between 0 and 1.');
    for (const [k,v] of Object.entries({unitsPerLot,minimumSize,maximumSize,sizeStep})) if (!Number.isFinite(v)||v<=0) throw new Error(`${k} must be explicitly configured as positive.`);
    if (minimumSize>maximumSize) throw new Error('minimumSize cannot exceed maximumSize.');
    this.config={riskFraction,unitsPerLot,minimumSize,maximumSize,sizeStep};
  }
  calculate({ virtualEquity, entryPrice, stopLoss } = {}) {
    const equity=Number(virtualEquity), entry=Number(entryPrice), stop=Number(stopLoss), distance=Math.abs(entry-stop);
    if (![equity,entry,stop].every(Number.isFinite)||equity<=0||entry<=0||distance<=0) throw new Error('Valid virtualEquity, entryPrice and stopLoss are required.');
    const riskBudget=equity*this.config.riskFraction; const raw=(riskBudget/distance)/this.config.unitsPerLot; const stepped=Math.floor(raw/this.config.sizeStep)*this.config.sizeStep;
    const size=Number(Math.min(this.config.maximumSize,stepped).toFixed(8));
    if (size<this.config.minimumSize) return { allowed:false, size:0, riskBudget, reason:'BELOW_CONFIGURED_MINIMUM' };
    return { allowed:true, size, riskBudget, mode:'PAPER', virtualOnly:true };
  }
}
export default LotSizeManager;

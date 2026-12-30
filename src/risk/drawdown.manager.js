// ===============================================
// File: src/risk/drawdown.manager.js
// Purpose: Enforce peak and intraday equity drawdown, including floating P&L.
// ===============================================
export class DrawdownManager {
  constructor({ maximumDrawdownFraction = null, maximumDailyLossFraction = 0.02, pause } = {}) {
    if (maximumDrawdownFraction !== null && (!Number.isFinite(maximumDrawdownFraction) || maximumDrawdownFraction <= 0 || maximumDrawdownFraction > 0.02)) throw new Error('maximumDrawdownFraction must be null or no greater than 2%.');
    if (!Number.isFinite(maximumDailyLossFraction) || maximumDailyLossFraction <= 0 || maximumDailyLossFraction > 0.02) throw new Error('maximumDailyLossFraction must be positive and no greater than 2%.');
    this.maximum=maximumDrawdownFraction; this.maximumDaily=maximumDailyLossFraction; this.pause=pause;
  }
  evaluate({ peakEquity, currentEquity, dailyStartingEquity, dailyRealizedPnl, dailyUnrealizedPnl } = {}) {
    const peak=Number(peakEquity), current=Number(currentEquity), start=Number(dailyStartingEquity), realized=Number(dailyRealizedPnl), unrealized=Number(dailyUnrealizedPnl);
    if (![peak,current,start,realized,unrealized].every(Number.isFinite)||peak<=0||current<0||start<=0) throw new Error('Complete account equity and daily P&L data are required.');
    const drawdownFraction=Math.max(0,(peak-current)/peak);
    const dailyEquity=start+realized+unrealized;
    const dailyLossFraction=Math.max(0,(start-dailyEquity)/start);
    return {drawdownFraction,maximumDrawdownFraction:this.maximum,breached:this.maximum!==null&&drawdownFraction>=this.maximum,dailyLossFraction,maximumDailyLossFraction:this.maximumDaily,dailyLossBreached:dailyLossFraction>=this.maximumDaily,dailyStartingEquity:start,dailyEquity,includesUnrealized:true};
  }
  async enforce(snapshot) { const result=this.evaluate(snapshot); if(result.breached||result.dailyLossBreached){if(typeof this.pause!=='function')throw new Error('Drawdown breached but no safety pause handler is configured.');await this.pause(result.dailyLossBreached?'PAPER daily drawdown limit reached.':'PAPER maximum drawdown reached.');} return result; }
}
export default DrawdownManager;

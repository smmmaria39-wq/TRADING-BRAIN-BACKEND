// ===============================================
// File: src/simulation/profit.monitor.js
// Purpose: Monitor virtual positions against supplied mark prices and their configured exit levels.
// ===============================================


export class ProfitMonitor {
  constructor({ positionRepository, pnlCalculator }={}) { if(!positionRepository||typeof pnlCalculator!=='function')throw new TypeError('positionRepository and pnlCalculator are required.');this.repository=positionRepository;this.pnlCalculator=pnlCalculator; }
  async inspect(positionId,markPrice) { const p=await this.repository.getPosition(positionId);if(!p||p.status!=='OPEN')throw new Error('Open virtual position not found.');if(!Number.isFinite(markPrice)||markPrice<=0)throw new Error('markPrice must be positive.');const pnl=this.pnlCalculator(p,markPrice);if(!Number.isFinite(pnl))throw new Error('P&L calculator returned an invalid value.');return {positionId,symbol:p.symbol,markPrice,unrealizedPnl:pnl,mode:'PAPER'}; }
}
export default ProfitMonitor;

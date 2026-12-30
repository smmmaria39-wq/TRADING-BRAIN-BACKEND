// Mark-to-market monitor for PAPER positions; never submits broker orders.
export class ProfitMonitor {
  constructor({positionRepository,pnlCalculator}={}) { if(!positionRepository||typeof pnlCalculator!=='function') throw new TypeError('positionRepository and pnlCalculator are required.'); this.repository=positionRepository; this.pnlCalculator=pnlCalculator; }
  async inspect(positionId,markPrice) {
    const p=await this.repository.getPosition(positionId); if(!p||p.status!=='OPEN'||p.mode&&p.mode!=='PAPER') throw new Error('Open PAPER virtual position not found.');
    if(!Number.isFinite(markPrice)||markPrice<=0) throw new Error('markPrice must be positive.');
    const pnl=this.pnlCalculator(p,markPrice);
    if (pnl === null || pnl === undefined) throw new Error('P&L calculator did not return a value.'); if(!Number.isFinite(pnl)) throw new Error('P&L calculator returned an invalid value.');
    return {positionId,symbol:p.symbol,markPrice,unrealizedPnl:pnl,mode:'PAPER',inspectedAt:new Date().toISOString()};
  }
  async inspectOpen(markPrices={}) {
    if(!this.repository.listPositions) throw new Error('Position listing is unavailable.');
    const positions=await this.repository.listPositions({status:'OPEN',limit:5000}); const results=[];
    for(const p of positions) { const price=Number(markPrices[p.symbol]); if(Number.isFinite(price)&&price>0) results.push(await this.inspect(p.positionId,price)); }
    return results;
  }
}
export default ProfitMonitor;

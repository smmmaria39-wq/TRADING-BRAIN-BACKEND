// Persistent PAPER-only virtual position lifecycle.
export class PositionManager {
  constructor({repository,idFactory}={}) { if(!repository) throw new TypeError('A virtual-position repository is required.'); this.repository=repository; this.idFactory=idFactory||(()=>`paper-${Date.now()}-${Math.random().toString(36).slice(2,10)}`); }
  async open(input={}) {
    const {symbol,direction,size,entryPrice,stopLoss}=input;
    if(!symbol||!['LONG','SHORT'].includes(direction)||![size,entryPrice,stopLoss].every(Number.isFinite)||size<=0||entryPrice<=0||stopLoss<=0) throw new Error('Invalid virtual position input.');
    if (input.mode && input.mode !== 'PAPER') throw new Error('Only PAPER virtual positions may be opened.');
    if (input.decisionId && this.repository.findPositionByDecisionId) { const existing = await this.repository.findPositionByDecisionId(input.decisionId); if (existing) return existing; }
    if (input.mode && input.mode !== 'PAPER') throw new Error('Only PAPER virtual positions may be opened.');
    if (input.decisionId && this.repository.findPositionByDecisionId) { const existing = await this.repository.findPositionByDecisionId(input.decisionId); if (existing) return existing; }
    const id=this.idFactory(); if(!id) throw new Error('Position ID generation failed.');
    const position={...input,positionId:id,symbol:String(symbol).toUpperCase(),direction,size,entryPrice,stopLoss,status:'OPEN',mode:'PAPER',openedAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    await this.repository.savePosition(id,position); return position;
  }
  async updateMark(positionId,markPrice,unrealizedPnl) {
    const current=await this.repository.getPosition(positionId); if(!current||current.status!=='OPEN') throw new Error('Open virtual position not found.');
    if(!Number.isFinite(markPrice)||markPrice<=0||!Number.isFinite(unrealizedPnl)) throw new Error('Invalid mark update.');
    const next={...current,markPrice,unrealizedPnl,updatedAt:new Date().toISOString(),mode:'PAPER'}; await this.repository.savePosition(positionId,next); return next;
  }
  async close(positionId,{exitPrice,realizedPnl,reason}={}) {
    const current=await this.repository.getPosition(positionId); if(!current||current.status!=='OPEN') throw new Error('Open virtual position not found.');
    if(!Number.isFinite(exitPrice)||exitPrice<=0||!Number.isFinite(realizedPnl)||!String(reason||'').trim()) throw new Error('Valid exitPrice, realizedPnl and reason are required.');
    const next={...current,status:'CLOSED',exitPrice,realizedPnl,unrealizedPnl:0,exitReason:String(reason),closedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),mode:'PAPER'}; await this.repository.savePosition(positionId,next); return next;
  }
  async list(options={}) { return this.repository.listPositions(options); }
}
export default PositionManager;

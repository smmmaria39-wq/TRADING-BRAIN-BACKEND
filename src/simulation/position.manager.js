// ===============================================
// File: src/simulation/position.manager.js
// Purpose: Create, update and close virtual positions with a persistent paper-only ledger.
// ===============================================


export class PositionManager {
  constructor({ repository, idFactory }={}) { if(!repository)throw new TypeError('A virtual-position repository is required.');this.repository=repository;this.idFactory=idFactory||(()=>`paper-${Date.now()}-${Math.random().toString(36).slice(2,10)}`); }
  async open(input) { const {symbol,direction,size,entryPrice,stopLoss}=input||{};if(!symbol||!['LONG','SHORT'].includes(direction)||![size,entryPrice,stopLoss].every(Number.isFinite)||size<=0||entryPrice<=0)throw new Error('Invalid virtual position input.');const id=this.idFactory();const position={...input,positionId:id,symbol,direction,size,entryPrice,stopLoss,status:'OPEN',mode:'PAPER',openedAt:new Date().toISOString(),updatedAt:new Date().toISOString()};await this.repository.savePosition(id,position);return position; }
  async updateMark(positionId,markPrice,unrealizedPnl) { const current=await this.repository.getPosition(positionId);if(!current||current.status!=='OPEN')throw new Error('Open virtual position not found.');if(!Number.isFinite(markPrice)||markPrice<=0||!Number.isFinite(unrealizedPnl))throw new Error('Invalid mark update.');const next={...current,markPrice,unrealizedPnl,updatedAt:new Date().toISOString(),mode:'PAPER'};await this.repository.savePosition(positionId,next);return next; }
  async close(positionId,{exitPrice,realizedPnl,reason}={}) { const current=await this.repository.getPosition(positionId);if(!current||current.status!=='OPEN')throw new Error('Open virtual position not found.');if(!Number.isFinite(exitPrice)||exitPrice<=0||!Number.isFinite(realizedPnl)||!reason)throw new Error('Valid exitPrice, realizedPnl and reason are required.');const next={...current,status:'CLOSED',exitPrice,realizedPnl,exitReason:String(reason),closedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),mode:'PAPER'};await this.repository.savePosition(positionId,next);return next; }
  list(options) { return this.repository.listPositions(options); }
}
export default PositionManager;

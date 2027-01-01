// ===============================================
// File: src/simulation/position.manager.js
// Purpose: Idempotent PAPER position lifecycle and cost-aware mark/close tracking.
// ===============================================
export class PositionManager {
  constructor({repository,idFactory}={}) { if(!repository?.savePosition||!repository?.getPosition||!repository?.listPositions)throw new TypeError('A complete virtual-position repository is required.');this.repository=repository;this.idFactory=idFactory||(()=>`paper-${Date.now()}-${Math.random().toString(36).slice(2,10)}`); }
  async open(input={}) {
    const {symbol,direction,size,entryPrice,stopLoss,takeProfit,decisionId}=input;
    if(!symbol||!['LONG','SHORT'].includes(direction)||![size,entryPrice,stopLoss].every(Number.isFinite)||size<=0||entryPrice<=0||stopLoss<=0||(takeProfit!=null&&(!Number.isFinite(takeProfit)||takeProfit<=0)))throw new Error('Valid symbol, direction, size, entry, stop and target are required.');
    if(direction==='LONG'&&(!(stopLoss<entryPrice)||(takeProfit!=null&&!(takeProfit>entryPrice))))throw new Error('LONG stop/target placement is invalid.');if(direction==='SHORT'&&(!(stopLoss>entryPrice)||(takeProfit!=null&&!(takeProfit<entryPrice))))throw new Error('SHORT stop/target placement is invalid.');
    if(decisionId){const previous=await this.repository.listPositions({limit:5000});if(previous.some(p=>p.decisionId===decisionId&&p.status!=='CANCELLED'))throw new Error('Duplicate decision already has a PAPER position.');}
    const id=this.idFactory();if(!id)throw new Error('Position ID generation failed.');const now=new Date().toISOString();
    const position={...input,positionId:id,symbol:String(symbol).toUpperCase(),direction,size,entryPrice,stopLoss,takeProfit,status:'OPEN',mode:'PAPER',unrealizedPnl:0,openedAt:now,updatedAt:now};await this.repository.savePosition(id,position);return position;
  }
  async updateMark(positionId,markPrice,unrealizedPnl,{spread=0,slippage=0,commission=0,swap=0}={}) {const current=await this.repository.getPosition(positionId);if(!current||current.status!=='OPEN')throw new Error('Open virtual position not found.');if(!Number.isFinite(markPrice)||markPrice<=0||![unrealizedPnl,spread,slippage,commission,swap].every(Number.isFinite)||[spread,slippage,commission].some(v=>v<0))throw new Error('Invalid mark or cost update.');const next={...current,markPrice,unrealizedPnl:unrealizedPnl-commission-swap,markCosts:{spread,slippage,commission,swap},updatedAt:new Date().toISOString(),mode:'PAPER'};await this.repository.savePosition(positionId,next);return next;}
  async close(positionId,{exitPrice,realizedPnl,reason,spread=0,slippage=0,commission=0,swap=0}={}) {const current=await this.repository.getPosition(positionId);if(!current||current.status!=='OPEN')throw new Error('Open virtual position not found.');if(!Number.isFinite(exitPrice)||exitPrice<=0||!Number.isFinite(realizedPnl)||!String(reason||'').trim()||![spread,slippage,commission,swap].every(Number.isFinite))throw new Error('Valid exit price, net P&L, reason and execution costs are required.');const grossPnl=realizedPnl+commission+swap;const next={...current,status:'CLOSED',exitPrice,grossPnl,realizedPnl,unrealizedPnl:0,exitCosts:{spread,slippage,commission,swap},totalCosts:Number(current.execution?.costs||0)+commission+swap,exitReason:String(reason),closedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),mode:'PAPER'};await this.repository.savePosition(positionId,next);return next;}
  async list(options={}) {return this.repository.listPositions(options);}
}
export default PositionManager;

// ===============================================
// File: src/simulation/simulated-execution.js
// Purpose: Model paper-only entry/exit prices from explicitly supplied spread and slippage assumptions.
// ===============================================


export class SimulatedExecution {
  constructor({ spreadModel, slippageModel }={}) { if(typeof spreadModel!=='function'||typeof slippageModel!=='function')throw new Error('Explicit spreadModel and slippageModel functions are required.');this.spreadModel=spreadModel;this.slippageModel=slippageModel; }
  simulate({ side, referencePrice, quote, context={} }={}) { if(!['BUY','SELL'].includes(side)||!Number.isFinite(referencePrice)||referencePrice<=0)throw new Error('Valid side and referencePrice are required.');const spread=this.spreadModel({side,quote,context}),slippage=this.slippageModel({side,quote,context});if(!Number.isFinite(spread)||spread<0||!Number.isFinite(slippage)||slippage<0)throw new Error('Spread/slippage models must return non-negative finite price amounts.');const direction=side==='BUY'?1:-1;return {mode:'PAPER',simulated:true,referencePrice,spread,slippage,assumedFillPrice:referencePrice+direction*(spread/2+slippage),executedAt:new Date().toISOString()}; }
}
export default SimulatedExecution;

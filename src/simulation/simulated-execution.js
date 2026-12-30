// PAPER fill model. Spread/slippage are explicit price amounts, not live execution.
export class SimulatedExecution {
  constructor({spreadModel,slippageModel,maxSpread=Infinity,maxSlippage=Infinity}={}) { if(typeof spreadModel!=='function'||typeof slippageModel!=='function') throw new Error('Explicit spreadModel and slippageModel functions are required.'); if(maxSpread<0||maxSlippage<0) throw new Error('Execution caps must be non-negative.'); this.spreadModel=spreadModel; this.slippageModel=slippageModel; this.maxSpread=maxSpread; this.maxSlippage=maxSlippage; }
  simulate({side,referencePrice,quote,context={}}={}) {
    if(!['BUY','SELL'].includes(side)||!Number.isFinite(referencePrice)||referencePrice<=0) throw new Error('Valid side and referencePrice are required.');
    if (quote && quote.mid !== undefined && (!Number.isFinite(Number(quote.mid)) || Number(quote.mid) <= 0)) throw new Error('Quote mid must be a positive finite value.');
    const spread=this.spreadModel({side,quote,context}),slippage=this.slippageModel({side,quote,context});
    if(!Number.isFinite(spread)||spread<0||spread>this.maxSpread||!Number.isFinite(slippage)||slippage<0||slippage>this.maxSlippage) throw new Error('Spread/slippage assumptions are invalid or exceed configured caps.');
    const direction=side==='BUY'?1:-1, assumedFillPrice=referencePrice+direction*(spread/2+slippage);
    if(!Number.isFinite(assumedFillPrice)||assumedFillPrice<=0) throw new Error('Simulated fill price is invalid.');
    return {mode:'PAPER',simulated:true,assumptionsOnly:true,referencePrice,spread,slippage,assumedFillPrice,executedAt:new Date().toISOString()};
  }
}
export default SimulatedExecution;

// ===============================================
// File: src/simulation/simulated-execution.js
// Purpose: PAPER-only bid/ask fills with explicit spread, slippage and costs.
// ===============================================
export class SimulatedExecution {
  constructor({ spreadModel, slippageModel, commissionModel, swapModel, maxSpread = Infinity, maxSlippage = Infinity } = {}) {
    if (typeof spreadModel!=='function'||typeof slippageModel!=='function'||typeof commissionModel!=='function'||typeof swapModel!=='function') throw new Error('Spread, slippage, commission and swap models must all be explicitly configured.');
    if (maxSpread<0||maxSlippage<0) throw new Error('Execution caps must be non-negative.');
    this.spreadModel=spreadModel;this.slippageModel=slippageModel;this.commissionModel=commissionModel;this.swapModel=swapModel;this.maxSpread=maxSpread;this.maxSlippage=maxSlippage;
  }
  simulate({ side, referencePrice, quote={}, context={} }={}) {
    if(!['BUY','SELL'].includes(side))throw new Error('A BUY or SELL side is required.');
    const bid=Number(quote.bid),ask=Number(quote.ask);
    let spread,basePrice;
    if(Number.isFinite(bid)&&Number.isFinite(ask)&&bid>0&&ask>=bid){spread=ask-bid;basePrice=side==='BUY'?ask:bid;}
    else {spread=this.spreadModel({side,quote,context});basePrice=Number(referencePrice);}
    const slippage=this.slippageModel({side,quote,context});
    if(!Number.isFinite(basePrice)||basePrice<=0||!Number.isFinite(spread)||spread<0||spread>this.maxSpread||!Number.isFinite(slippage)||slippage<0||slippage>this.maxSlippage)throw new Error('No valid quote or configured spread/slippage fallback; PAPER fill refused.');
    const adverse=side==='BUY'?slippage:-slippage;
    const assumedFillPrice=basePrice+adverse;
    const size=Number(context.size);
    const commission=this.commissionModel({symbol:context.symbol,size,side,context});
    const swap=this.swapModel({symbol:context.symbol,size,side,context,rollover:context.rollover===true});
    if(!Number.isFinite(commission)||commission<0||!Number.isFinite(swap))throw new Error('Commission and swap must be explicitly configured and finite.');
    if(!Number.isFinite(assumedFillPrice)||assumedFillPrice<=0)throw new Error('Simulated fill price is invalid.');
    return {mode:'PAPER',simulated:true,side,referencePrice:basePrice,bid:Number.isFinite(bid)?bid:null,ask:Number.isFinite(ask)?ask:null,spread,slippage,assumedFillPrice,commission,swap,costs:commission+swap,executedAt:new Date().toISOString(),assumptions:{spreadSource:Number.isFinite(bid)&&Number.isFinite(ask)?'CONNECTOR_BID_ASK':'CONFIGURED_FALLBACK',slippageSource:'PAPER_CONFIG',commissionSource:'INSTRUMENT_CONFIG',swapSource:context.rollover?'INSTRUMENT_ROLLOVER_CONFIG':'NOT_APPLICABLE'}};
  }
}
export default SimulatedExecution;

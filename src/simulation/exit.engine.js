// Evaluates configured PAPER exit rules and protective price levels.
export class ExitEngine {
  constructor({exitRules=[]}={}) { if(!Array.isArray(exitRules)||exitRules.some(x=>typeof x!=='function')) throw new TypeError('exitRules must be an array of functions.'); this.rules=exitRules; }
  evaluate(position,market={}) {
    if(!position||position.status!=='OPEN'||(position.mode&&position.mode!=='PAPER')||!Number.isFinite(market.price)||market.price<=0) throw new Error('An open PAPER position and valid market price are required.');
    const price=market.price;
    if(Number.isFinite(position.stopLoss) && ((position.direction==='LONG'&&price<=position.stopLoss)||(position.direction==='SHORT'&&price>=position.stopLoss))) return {shouldExit:true,reason:'STOP_LOSS',assumedPrice:price,mode:'PAPER',source:'SIMULATED_MARKET_PRICE'};
    if(Number.isFinite(position.takeProfit) && ((position.direction==='LONG'&&price>=position.takeProfit)||(position.direction==='SHORT'&&price<=position.takeProfit))) return {shouldExit:true,reason:'TAKE_PROFIT',assumedPrice:price,mode:'PAPER',source:'SIMULATED_MARKET_PRICE'};
    for(const rule of this.rules) { const result=rule(position,market); if(result?.exit===true) return {shouldExit:true,reason:String(result.reason||'CONFIGURED_EXIT_RULE'),assumedPrice:price,mode:'PAPER',source:'SIMULATED_MARKET_PRICE'}; }
    return {shouldExit:false,reason:null,assumedPrice:null,mode:'PAPER',source:'SIMULATED_MARKET_PRICE'};
  }
}
export default ExitEngine;

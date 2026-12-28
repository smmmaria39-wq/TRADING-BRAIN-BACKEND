// ===============================================
// File: src/simulation/exit.engine.js
// Purpose: Determine paper-position exit events from validated price/stop/target conditions and explicit rules.
// ===============================================


export class ExitEngine {
  constructor({ exitRules=[] }={}) { if(!Array.isArray(exitRules)||exitRules.some(x=>typeof x!=='function'))throw new TypeError('exitRules must be an array of functions.');this.rules=exitRules; }
  evaluate(position,market={}) { if(!position||position.status!=='OPEN'||!Number.isFinite(market.price)||market.price<=0)throw new Error('An open position and valid market price are required.');for(const rule of this.rules){const result=rule(position,market);if(result?.exit===true)return {shouldExit:true,reason:String(result.reason||'CONFIGURED_EXIT_RULE'),assumedPrice:market.price,mode:'PAPER'};}return {shouldExit:false,reason:null,assumedPrice:null,mode:'PAPER'}; }
}
export default ExitEngine;

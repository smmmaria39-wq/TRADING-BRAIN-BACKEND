// ===============================================
// File: src/strategies/price-action.strategy.js
// Purpose: Evaluate configured candle and market-structure pattern evidence for price-action signals.
// ===============================================


export class PriceActionStrategy {
  constructor({ enabled=true, acceptedPatternNames=[] }={}) { this.enabled=enabled;this.patterns=new Set(acceptedPatternNames); }
  evaluate(input={}) { const pa=input.features?.priceAction||input.features?.candles;const base={strategy:'PRICE_ACTION',evaluatedAt:new Date().toISOString(),evidence:[]};if(!this.enabled||!pa)return {...base,status:'NOT_APPLICABLE',direction:'NEUTRAL'};const found=(pa.patterns||[]).filter(p=>this.patterns.has(p.name)&&['BULLISH','BEARISH','POTENTIAL_BULLISH','POTENTIAL_BEARISH'].includes(p.direction));const directions=new Set(found.map(p=>p.direction.replace('POTENTIAL_','')));const direction=directions.size===1?[...directions][0]:'NEUTRAL';const signal=directions.size===1;return {...base,status:signal?'SIGNAL':'NO_SIGNAL',direction,evidence:found.map(p=>({type:'PRICE_ACTION_PATTERN',value:p.name}))}; }
}
export default PriceActionStrategy;

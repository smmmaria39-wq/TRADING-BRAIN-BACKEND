// ===============================================
// File: src/strategies/reversal.strategy.js
// Purpose: Conservatively evaluate configured reversal evidence from structure and candle analysis.
// ===============================================


export class ReversalStrategy {
  constructor({ enabled=true, acceptedPatternNames=[] }={}) { this.enabled=enabled;this.patterns=new Set(acceptedPatternNames); }
  evaluate(input={}) { const structure=input.features?.structure,patterns=input.features?.candles?.patterns||[];const base={strategy:'REVERSAL',evaluatedAt:new Date().toISOString(),evidence:[]};if(!this.enabled||!structure||!Array.isArray(patterns))return {...base,status:'NOT_APPLICABLE',direction:'NEUTRAL'};const accepted=patterns.filter(p=>this.patterns.has(p.name));const opposing=structure.direction==='UPTREND'?'BEARISH':structure.direction==='DOWNTREND'?'BULLISH':'NEUTRAL';const match=accepted.find(p=>p.direction===opposing||p.direction===`POTENTIAL_${opposing}`);const signal=Boolean(match)&&opposing!=='NEUTRAL';return {...base,status:signal?'SIGNAL':'NO_SIGNAL',direction:signal?opposing:'NEUTRAL',evidence:signal?[{type:'REVERSAL_PATTERN',value:match.name},{type:'PRIOR_STRUCTURE',value:structure.direction}]:[]}; }
}
export default ReversalStrategy;

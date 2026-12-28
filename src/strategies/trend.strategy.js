// ===============================================
// File: src/strategies/trend.strategy.js
// Purpose: Evaluate explicitly configured trend evidence without inventing entry thresholds.
// ===============================================


export class TrendStrategy {
  constructor({ enabled=true, allowedStrengths=[] }={}) { this.enabled=enabled;this.allowedStrengths=new Set(allowedStrengths); }
  evaluate(input={}) { const trend=input.features?.trend;const base={strategy:'TREND',evaluatedAt:new Date().toISOString(),evidence:[]};if(!this.enabled||!trend)return {...base,status:'NOT_APPLICABLE',direction:'NEUTRAL'};const direction=trend.direction==='UPTREND'?'BULLISH':trend.direction==='DOWNTREND'?'BEARISH':'NEUTRAL';const strength=trend.strength??null;const accepted=direction!=='NEUTRAL'&&(!this.allowedStrengths.size||this.allowedStrengths.has(strength));return {...base,status:accepted?'SIGNAL':'NO_SIGNAL',direction:accepted?direction:'NEUTRAL',evidence:[{type:'TREND_DIRECTION',value:trend.direction},{type:'TREND_STRENGTH',value:strength}]}; }
}
export default TrendStrategy;

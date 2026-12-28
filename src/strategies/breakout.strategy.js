// ===============================================
// File: src/strategies/breakout.strategy.js
// Purpose: Evaluate completed-candle breakout evidence supplied by the analysis layer.
// ===============================================


export class BreakoutStrategy {
  constructor({ enabled=true }={}) { this.enabled=enabled; }
  evaluate(input={}) { const b=input.features?.breakout;const base={strategy:'BREAKOUT',evaluatedAt:new Date().toISOString(),evidence:[]};if(!this.enabled||!b)return {...base,status:'NOT_APPLICABLE',direction:'NEUTRAL'};const direction=b.direction==='BULLISH'?'BULLISH':b.direction==='BEARISH'?'BEARISH':'NEUTRAL';const ok=b.status==='BREAKOUT_CONFIRMED'&&direction!=='NEUTRAL'&&b.confirmedByClose!==false;return {...base,status:ok?'SIGNAL':'NO_SIGNAL',direction:ok?direction:'NEUTRAL',evidence:[{type:'BREAKOUT_STATUS',value:b.status},{type:'BREAKOUT_ZONE',value:b.zone||null},{type:'CANDLE_TIME',value:b.candleTime||null}]}; }
}
export default BreakoutStrategy;

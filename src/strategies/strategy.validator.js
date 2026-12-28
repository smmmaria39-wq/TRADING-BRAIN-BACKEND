// ===============================================
// File: src/strategies/strategy.validator.js
// Purpose: Validate strategy output schema, evidence, timestamps and allowed result statuses.
// ===============================================


const STATUSES=new Set(['SIGNAL','NO_SIGNAL','NOT_APPLICABLE']);
export function validateStrategyResult(result,{strategyName,now=Date.now(),maxAgeMs}={}) { const errors=[];if(!result||typeof result!=='object')return {valid:false,errors:['RESULT_REQUIRED']};if(result.strategy!==strategyName)errors.push('STRATEGY_NAME_MISMATCH');if(!STATUSES.has(result.status))errors.push('INVALID_STATUS');if(!['BULLISH','BEARISH','NEUTRAL'].includes(result.direction))errors.push('INVALID_DIRECTION');if(!Array.isArray(result.evidence)||result.evidence.some(x=>!x||typeof x.type!=='string'))errors.push('INVALID_EVIDENCE');const at=Date.parse(result.evaluatedAt||'');if(!Number.isFinite(at))errors.push('INVALID_TIMESTAMP');else if(Number.isFinite(maxAgeMs)&&maxAgeMs>0&&Math.abs(now-at)>maxAgeMs)errors.push('STALE_RESULT');if(result.status==='SIGNAL'&&result.direction==='NEUTRAL')errors.push('SIGNAL_REQUIRES_DIRECTION');return {valid:errors.length===0,errors}; }
export default validateStrategyResult;

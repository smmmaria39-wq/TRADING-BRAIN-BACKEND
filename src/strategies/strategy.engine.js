// ===============================================
// File: src/strategies/strategy.engine.js
// Purpose: Run enabled registered strategies against shared features and validate every result.
// ===============================================

import { validateStrategyResult } from './strategy.validator.js';

export class StrategyEngine {
  constructor({ registry, enabledStrategies, minimumAgreement }={}) { if(!registry||!Array.isArray(enabledStrategies)||!enabledStrategies.length)throw new Error('registry and enabledStrategies must be configured.');if(!Number.isInteger(minimumAgreement)||minimumAgreement<1||minimumAgreement>enabledStrategies.length)throw new Error('minimumAgreement must be explicitly configured within the enabled strategy count.');this.registry=registry;this.enabled=[...enabledStrategies];this.minimumAgreement=minimumAgreement; }
  evaluate(input={}) { const results=this.enabled.map(name=>{const result=this.registry.get(name).evaluate(input);const checked=validateStrategyResult(result,{strategyName:name});if(!checked.valid)throw new Error(`Invalid strategy output from ${name}: ${checked.errors.join(', ')}`);return result;});const signals=results.filter(r=>r.status==='SIGNAL');const directions=new Set(signals.map(r=>r.direction));const agreement=directions.size===1&&signals.length>=this.minimumAgreement;return {status:agreement?'SIGNAL':'NO_SIGNAL',direction:agreement?[...directions][0]:'NEUTRAL',agreementCount:agreement?signals.length:0,requiredAgreement:this.minimumAgreement,results,evaluatedAt:new Date().toISOString()}; }
}
export default StrategyEngine;

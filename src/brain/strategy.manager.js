// ===============================================
// File: src/brain/strategy.manager.js
// Purpose: Runs the existing StrategyRegistry contract safely.
// ===============================================
import { validateStrategyResult } from '../strategies/strategy.validator.js';

export class StrategyManager {
 constructor({ registry, validator = null, enabledStrategies = null } = {}) {
  if (!registry) throw new Error('Strategy registry is required.');
  this.registry = registry;
  this.validator = validator;
  this.enabledStrategies = Array.isArray(enabledStrategies) ? [...enabledStrategies] : null;
 }
 getRegisteredStrategies() {
  if (this.enabledStrategies) return this.enabledStrategies.map(name => ({ name, strategy: this.registry.get(name) }));
  if (typeof this.registry.getEnabledStrategies === 'function') return this.registry.getEnabledStrategies();
  if (typeof this.registry.list === 'function' && typeof this.registry.get === 'function') return this.registry.list().map(name => ({ name, strategy: this.registry.get(name) }));
  throw new Error('Strategy registry must expose getEnabledStrategies() or list()/get().');
 }
 async evaluate(input) {
  if (!input || typeof input !== 'object' || !input.symbol || !input.timeframe) throw new Error('Strategy input requires symbol and timeframe.');
  const registered = this.getRegisteredStrategies();
  if (!Array.isArray(registered)) throw new Error('Strategy registry returned an invalid list.');
  const results = [];
  for (const item of registered) {
   const name = typeof item?.name === 'string' ? item.name : item?.strategy?.name;
   const strategy = item?.strategy || item;
   if (!name || !strategy || (typeof strategy.evaluate !== 'function' && typeof strategy.analyze !== 'function')) throw new Error('Invalid registered strategy module.');
   const output = await (strategy.evaluate || strategy.analyze).call(strategy, input);
   const checked = this.validator?.validate
    ? await this.validator.validate({ strategyName: name, output, input })
    : validateStrategyResult(output, { strategyName: name });
   if (checked !== true && checked?.valid !== true) {
    results.push({ strategy: name, status: 'INVALID', direction: 'NEUTRAL', evidence: [], validationErrors: checked?.errors || ['INVALID_STRATEGY_RESULT'] });
    continue;
   }
   results.push({ ...output, strategy: name, evidence: Array.isArray(output.evidence) ? output.evidence : [] });
  }
  return { symbol: input.symbol, timeframe: input.timeframe, evaluatedAt: new Date().toISOString(), strategyCount: results.length, results };
 }
}
export default StrategyManager;

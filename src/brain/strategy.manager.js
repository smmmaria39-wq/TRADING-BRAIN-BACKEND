// ===============================================
// File: src/brain/strategy.manager.js
// Purpose: Run registered strategies against normalized inputs and expose exact configuration blockers.
// ===============================================
import { validateStrategyResult } from '../strategies/strategy.validator.js';
import { environment } from '../config/environment.js';

export class StrategyManager {
  constructor({ registry, validator = null, enabledStrategies = null, mode = environment.defaultMode } = {}) {
    if (!registry) throw new Error('Strategy registry is required.');
    if (enabledStrategies !== null && (!Array.isArray(enabledStrategies) || enabledStrategies.some(x => typeof x !== 'string' || !x.trim()))) throw new TypeError('enabledStrategies must be an array of non-empty names.');
    this.registry = registry; this.validator = validator; this.enabledStrategies = enabledStrategies ? [...enabledStrategies] : null;
    this.mode = String(mode).trim().toUpperCase();
    if (!['PAPER', 'DEMO', 'LIVE'].includes(this.mode)) throw new Error('StrategyManager mode must be PAPER, DEMO or LIVE.');
  }
  getRegisteredStrategies() {
    if (this.enabledStrategies) return this.enabledStrategies.map(name => ({ name, strategy: this.registry.get(name) }));
    if (typeof this.registry.getEnabledStrategies === 'function') return this.registry.getEnabledStrategies();
    if (typeof this.registry.list === 'function' && typeof this.registry.get === 'function') return this.registry.list().map(name => ({ name, strategy: this.registry.get(name) }));
    throw new Error('STRATEGY_REGISTRY_CONTRACT_INVALID');
  }
  async evaluate(input) {
    if (!input || typeof input !== 'object' || !input.symbol || !['M5', 'M15'].includes(input.timeframe) || !input.features || typeof input.features !== 'object') {
      throw new Error('Strategy input requires symbol, supported timeframe and normalized features.');
    }
    const registered = this.getRegisteredStrategies();
    if (!Array.isArray(registered) || registered.length === 0) {
      return { symbol: input.symbol, timeframe: input.timeframe, mode: this.mode, strategyCount: 0, results: [], ready: false, blockers: ['NO_ENABLED_STRATEGIES'], evaluatedAt: new Date().toISOString() };
    }
    const results = [];
    for (const item of registered) {
      const name = item?.name || item?.strategy?.name;
      const strategy = item?.strategy || item;
      if (!name || typeof strategy?.evaluate !== 'function') {
        results.push({ strategy: name || 'UNKNOWN', status: 'INVALID', direction: 'NEUTRAL', evidence: [], validationErrors: ['STRATEGY_MODULE_INVALID'] });
        continue;
      }
      try {
        const output = await strategy.evaluate(input);
        const checked = this.validator?.validate
          ? await this.validator.validate({ strategyName: name, output, input })
          : validateStrategyResult(output, { strategyName: name });
        if (checked !== true && checked?.valid !== true) {
          results.push({ strategy: name, status: 'INVALID', direction: 'NEUTRAL', evidence: [], validationErrors: checked?.errors || ['INVALID_STRATEGY_RESULT'] });
          continue;
        }
        results.push({ ...output, strategy: name, evidence: Array.isArray(output.evidence) ? output.evidence.map(value => ({ ...value })) : [] });
      } catch (error) {
        results.push({ strategy: name, status: 'INVALID', direction: 'NEUTRAL', evidence: [], validationErrors: [error.code || 'STRATEGY_EVALUATION_FAILED'], error: error.message });
      }
    }
    const validCount = results.filter(result => result.status !== 'INVALID').length;
    return { symbol: input.symbol, timeframe: input.timeframe, mode: this.mode, evaluatedAt: new Date().toISOString(), strategyCount: results.length, validStrategyCount: validCount, results, ready: validCount > 0, blockers: validCount ? [] : ['NO_VALID_STRATEGY_RESULTS'] };
  }
}
export default StrategyManager;

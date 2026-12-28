// ===============================================
// File: src/strategies/strategy.registry.js
// Purpose: Register strategy modules and reject duplicate or unknown strategy names.
// ===============================================


export class StrategyRegistry {
  constructor() { this.strategies=new Map(); }
  register(name,strategy) { if(typeof name!=='string'||!name.trim())throw new Error('Strategy name is required.');if(this.strategies.has(name))throw new Error(`Duplicate strategy: ${name}`);if(!strategy||typeof strategy.evaluate!=='function')throw new TypeError('Strategy must expose evaluate(input).');this.strategies.set(name,strategy);return this; }
  get(name) { const item=this.strategies.get(name);if(!item)throw new Error(`Unknown strategy: ${name}`);return item; }
  list() { return [...this.strategies.keys()]; }
}
export default StrategyRegistry;

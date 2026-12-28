// ===============================================
// File: src/brain/strategy.manager.js
// Purpose: Selects and invokes registered strategy modules
// ===============================================

export class StrategyManager {
 constructor({ registry, validator }) {
  if (!registry) {
   throw new Error('Strategy registry is required.');
  }
  
  if (!validator) {
   throw new Error('Strategy validator is required.');
  }
  
  this.registry = registry;
  this.validator = validator;
 }
 
 getRegisteredStrategies() {
  if (typeof this.registry.getEnabledStrategies !== 'function') {
   throw new Error(
    'Strategy registry must implement getEnabledStrategies().'
   );
  }
  
  return this.registry.getEnabledStrategies();
 }
 
 async evaluate(input) {
  if (!input || typeof input !== 'object') {
   throw new Error('Strategy input is required.');
  }
  
  const strategies = this.getRegisteredStrategies();
  
  if (!Array.isArray(strategies)) {
   throw new Error('Strategy registry returned an invalid list.');
  }
  
  const results = [];
  
  for (const strategy of strategies) {
   if (
    !strategy ||
    typeof strategy.name !== 'string' ||
    typeof strategy.analyze !== 'function'
   ) {
    throw new Error('Invalid registered strategy module.');
   }
   
   const output = await strategy.analyze(input);
   
   if (typeof this.validator.validate !== 'function') {
    throw new Error(
     'Strategy validator must implement validate().'
    );
   }
   
   const validation = await this.validator.validate({
    strategyName: strategy.name,
    output,
    input
   });
   
   if (validation !== true && validation?.valid !== true) {
    throw new Error(
     `Strategy ${strategy.name} returned invalid output.`
    );
   }
   
   results.push({
    strategy: strategy.name,
    ...output
   });
  }
  
  return {
   symbol: input.symbol,
   timeframe: input.timeframe,
   evaluatedAt: new Date().toISOString(),
   strategyCount: results.length,
   results
  };
 }
}

export default StrategyManager;
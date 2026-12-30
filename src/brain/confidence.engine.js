// ===============================================
// File: src/brain/confidence.engine.js
// Purpose: Calculates documented evidence-based confidence scores
// ===============================================

export class ConfidenceEngine {
 constructor({ weights, calculationVersion } = {}) {
  if (!weights || typeof weights !== 'object') {
   throw new Error(
    'Confidence weights must be explicitly configured.'
   );
  }
  
  if (
   typeof calculationVersion !== 'string' ||
   !calculationVersion.trim()
  ) {
   throw new Error(
    'Confidence calculation version is required.'
   );
  }
  
  this.weights = Object.freeze({ ...weights });
  this.calculationVersion = calculationVersion;
  
  const values = Object.values(this.weights);
  
  if (
   values.length === 0 ||
   values.some(
    value =>
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0
   )
  ) {
   throw new Error('Confidence weights must be non-negative finite numbers.');
  }
  
  const totalWeight = values.reduce(
   (sum, value) => sum + value,
   0
  );
  
  if (totalWeight <= 0) {
   throw new Error('Total confidence weight must be greater than zero.');
  }
  
  this.totalWeight = totalWeight;
 }
 
 calculate(evidence) {
  if (!Array.isArray(evidence) || evidence.length === 0) {
   throw new Error('Confidence evidence must be a non-empty array.');
  }
  
  let weightedScore = 0;
  let appliedWeight = 0;
  
  const breakdown = [];
  const seenEvidence = new Set();
  
  for (const item of evidence) {
   if (!item || typeof item !== 'object') {
    throw new Error('Invalid confidence evidence item.');
   }
   
   const { name, score } = item;
   
   if (!Object.hasOwn(this.weights, name)) {
    throw new Error(`Unconfigured confidence evidence: ${name}`);
   }
   
   if (
    typeof score !== 'number' ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 100
   ) {
    throw new Error(
     `Evidence score for ${name} must be between 0 and 100.`
    );
   }
   
   if (seenEvidence.has(name)) {
    throw new Error(`Duplicate confidence evidence: ${name}`);
   }
   seenEvidence.add(name);

   const weight = this.weights[name];
   
   weightedScore += score * weight;
   appliedWeight += weight;
   
   breakdown.push({
    name,
    score,
    weight,
    weightedContribution: score * weight
   });
  }
  
  if (appliedWeight <= 0) {
   throw new Error('No configured confidence weight was applied.');
  }
  
  return {
   score: weightedScore / appliedWeight,
   evidenceCount: breakdown.length,
   calculationVersion: this.calculationVersion,
   appliedWeight,
   totalConfiguredWeight: this.totalWeight,
   evidence: breakdown,
   calculatedAt: new Date().toISOString(),
   interpretation: 'EVIDENCE_SCORE_NOT_A_GUARANTEE'
  };
 }
}

export default ConfidenceEngine;
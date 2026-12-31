// ===============================================
// File: src/brain/confidence.engine.js
// Purpose: Calculate complete, evidence-backed, mode/version-tagged confidence scores.
import { environment } from '../config/environment.js';
// ===============================================
export class ConfidenceEngine {
  constructor({ weights, calculationVersion = '1.0', requiredComponents = Object.keys(weights || {}), mode = environment.defaultMode } = {}) {
    if (!weights || typeof weights !== 'object' || !Object.keys(weights).length) throw new Error('Confidence weights must be explicitly configured.');
    if (!calculationVersion.trim()) throw new Error('Confidence calculation version is required.');
    const values = Object.values(weights);
    if (values.some(v => !Number.isFinite(v) || v < 0) || Math.abs(values.reduce((a,b)=>a+b,0)-1) > 1e-9) throw new Error('Confidence weights must be finite, non-negative and total 1.');
    if (!Array.isArray(requiredComponents) || requiredComponents.some(k => !Object.hasOwn(weights,k))) throw new Error('Required confidence components must exist in the weight map.');
    this.mode = String(mode).trim().toUpperCase();
    if (!['PAPER', 'DEMO', 'LIVE'].includes(this.mode)) throw new Error('ConfidenceEngine mode must be PAPER, DEMO or LIVE.');
    this.weights = Object.freeze({...weights});
    this.requiredComponents = Object.freeze([...requiredComponents]);
    this.calculationVersion = calculationVersion;
  }
  calculate(evidence) {
    if (!Array.isArray(evidence)) throw new Error('Confidence evidence must be an array.');
    const byName = new Map();
    for (const item of evidence) {
      if (!item || typeof item.name !== 'string' || !Object.hasOwn(this.weights,item.name)) throw new Error('Unknown confidence evidence component.');
      if (byName.has(item.name)) throw new Error(`Duplicate confidence evidence: ${item.name}`);
      if (!Number.isFinite(item.score) || item.score < 0 || item.score > 100) throw new Error(`Evidence score for ${item.name} must be between 0 and 100.`);
      byName.set(item.name,item.score);
    }
    const missing = this.requiredComponents.filter(name => !byName.has(name));
    if (missing.length) { const error = new Error(`Missing mandatory confidence evidence: ${missing.join(', ')}`); error.code='MISSING_CONFIDENCE_EVIDENCE'; error.missing=missing; throw error; }
    const breakdown = this.requiredComponents.map(name => ({ name, score: byName.get(name), weight: this.weights[name], weightedContribution: byName.get(name)*this.weights[name] }));
    return { score: breakdown.reduce((sum,item)=>sum+item.weightedContribution,0), mode:this.mode, calculationVersion:this.calculationVersion, configVersion:this.calculationVersion, appliedWeight:1, totalConfiguredWeight:1, evidence:breakdown, calculatedAt:new Date().toISOString(), interpretation:'EVIDENCE_SCORE_NOT_A_GUARANTEE' };
  }
}
export default ConfidenceEngine;

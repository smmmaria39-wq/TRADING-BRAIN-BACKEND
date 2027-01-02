// ===============================================
// File: src/brain/confidence.engine.js
// Purpose: Calculate confidence only from explicitly scored, configured evidence.
// ===============================================
import { environment } from '../config/environment.js';
export class ConfidenceEngine {
  constructor({ weights, calculationVersion = '1.0', requiredComponents = Object.keys(weights || {}), mode = environment.defaultMode } = {}) {
    if (!weights || typeof weights !== 'object' || Array.isArray(weights) || !Object.keys(weights).length) throw new Error('Confidence weights must be explicitly configured.');
    if (typeof calculationVersion !== 'string' || !calculationVersion.trim()) throw new Error('Confidence calculation version is required.');
    const entries = Object.entries(weights);
    if (entries.some(([k,v]) => !k || !Number.isFinite(v) || v < 0) || Math.abs(entries.reduce((s,[,v])=>s+v,0)-1)>1e-9) throw new Error('Confidence weights must be finite, non-negative and total 1.');
    if (!Array.isArray(requiredComponents) || requiredComponents.some(k => !Object.hasOwn(weights,k)) || new Set(requiredComponents).size !== requiredComponents.length) throw new Error('Required confidence components must be unique keys in the weight map.');
    this.mode = String(mode).trim().toUpperCase(); if (!['PAPER','DEMO','LIVE'].includes(this.mode)) throw new Error('ConfidenceEngine mode must be PAPER, DEMO or LIVE.');
    this.weights = Object.freeze({ ...weights }); this.requiredComponents = Object.freeze([...requiredComponents]); this.calculationVersion = calculationVersion.trim();
  }
  calculate(evidence) {
    if (!Array.isArray(evidence)) throw new TypeError('Confidence evidence must be an array.');
    const byName = new Map();
    for (const item of evidence) {
      if (!item || typeof item.name !== 'string' || !Object.hasOwn(this.weights,item.name)) { const e = new Error('Unknown confidence evidence component.'); e.code = 'UNKNOWN_CONFIDENCE_COMPONENT'; throw e; }
      if (byName.has(item.name)) { const e = new Error(`Duplicate confidence evidence: ${item.name}`); e.code = 'DUPLICATE_CONFIDENCE_COMPONENT'; throw e; }
      if (!Number.isFinite(item.score) || item.score < 0 || item.score > 100) { const e = new Error(`Evidence score for ${item.name} must be between 0 and 100.`); e.code = 'INVALID_CONFIDENCE_SCORE'; throw e; }
      byName.set(item.name,item.score);
    }
    const missing = this.requiredComponents.filter(name => !byName.has(name));
    if (missing.length) { const error = new Error(`Missing mandatory confidence evidence: ${missing.join(', ')}`); error.code='MISSING_CONFIDENCE_EVIDENCE'; error.missing=missing; throw error; }
    const breakdown = this.requiredComponents.map(name => ({ name, score: byName.get(name), weight: this.weights[name], weightedContribution: byName.get(name)*this.weights[name] }));
    const score = breakdown.reduce((sum,item)=>sum+item.weightedContribution,0);
    if (!Number.isFinite(score) || score < 0 || score > 100) { const error = new Error('Calculated confidence score is invalid.'); error.code = 'CONFIDENCE_RESULT_INVALID'; throw error; }
    return { score, mode:this.mode, calculationVersion:this.calculationVersion, configVersion:this.calculationVersion, appliedWeight:breakdown.reduce((s,x)=>s+x.weight,0), totalConfiguredWeight:1, evidence:breakdown, calculatedAt:new Date().toISOString(), interpretation:'EVIDENCE_SCORE_NOT_A_GUARANTEE' };
  }
}
export default ConfidenceEngine;

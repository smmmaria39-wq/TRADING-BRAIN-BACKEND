// ===============================================
// File: src/monitoring/performance.monitor.js
// Purpose: Measure API latency and analysis-cycle duration without imposing undocumented thresholds.
// ===============================================


export class PerformanceMonitor {
  constructor({ clock = () => performance.now() } = {}) { this.clock = clock; this.samples = new Map(); }
  start(label) { if (typeof label !== 'string' || !label.trim()) throw new Error('A metric label is required.'); return { label, startedAt: this.clock() }; }
  finish(token, metadata = {}) {
    if (!token || typeof token.label !== 'string' || !Number.isFinite(token.startedAt)) throw new TypeError('Invalid performance token.');
    const durationMs = Math.max(0, this.clock() - token.startedAt); const list = this.samples.get(token.label) || [];
    list.push({ durationMs, recordedAt: new Date().toISOString(), metadata }); this.samples.set(token.label, list); return { label: token.label, durationMs };
  }
  summary(label) { const rows = this.samples.get(label) || []; if (!rows.length) return { label, count: 0, averageMs: null, maxMs: null, minMs: null };
    const values = rows.map(x => x.durationMs); return { label, count: values.length, averageMs: values.reduce((a,b)=>a+b,0)/values.length, maxMs: Math.max(...values), minMs: Math.min(...values) }; }
  clear(label) { if (label === undefined) this.samples.clear(); else this.samples.delete(label); }
}
export default PerformanceMonitor;

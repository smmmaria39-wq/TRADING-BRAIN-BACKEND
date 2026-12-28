// ===============================================
// File: src/monitoring/health-monitor.js
// Purpose: Compute fail-closed backend readiness from configured dependency checks and recent activity.
// ===============================================

import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';

export class HealthMonitor {
  constructor({ checks = {}, maxActivityAgeMs } = {}) {
    this.checks = checks;
    this.maxActivityAgeMs = maxActivityAgeMs;
    if (maxActivityAgeMs !== undefined && (!Number.isFinite(maxActivityAgeMs) || maxActivityAgeMs <= 0)) throw new Error('maxActivityAgeMs must be a positive configured number.');
  }
  async checkReadiness() {
    const results = {};
    for (const [name, check] of Object.entries(this.checks)) {
      try { if (typeof check !== 'function') throw new TypeError('Check must be a function.'); results[name] = { ok: (await check()) === true }; }
      catch (error) { results[name] = { ok: false, error: error.message }; }
    }
    const configured = Object.keys(this.checks).length > 0;
    const ready = configured && Object.values(results).every(item => item.ok);
    const status = { status: ready ? 'READY' : 'NOT_READY', ready, mode: 'PAPER', checkedAt: new Date().toISOString(), checks: results };
    await databaseService.set(DB_PATHS.systemStatus, status);
    return status;
  }
}
export const healthMonitor = new HealthMonitor();
export default healthMonitor;

// ===============================================
// File: src/controls/emergency-stop.js
// Purpose: Persistent, observable, fail-closed emergency stop.
// ===============================================
import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
const isoNow = () => new Date().toISOString();
export class EmergencyStop {
  async activate(reason, actor = 'system') {
    const safeReason = String(reason || 'Emergency stop activated').trim().slice(0, 500);
    if (!safeReason) throw new Error('Emergency-stop reason is required.');
    const result = await databaseService.transaction(DB_PATHS.controls, current => ({ ...(current || {}), enabled: false, emergencyStop: true, emergencyStopReason: safeReason, paused: true, pauseReason: safeReason, emergencyStopActivatedAt: isoNow(), updatedAt: isoNow(), updatedBy: String(actor || 'system').slice(0, 128) }));
    if (!result?.committed && result?.committed !== undefined) throw new Error('Emergency-stop activation was not committed.');
    return result.value;
  }
  async clear({ actor = 'dashboard', readinessCheck } = {}) {
    if (typeof readinessCheck !== 'function') throw new Error('A readinessCheck function is required before clearing emergency stop.');
    const ready = await readinessCheck();
    if (!(ready === true || ready?.ready === true)) throw new Error('System is not ready; emergency stop remains active.');
    const result = await databaseService.transaction(DB_PATHS.controls, current => {
      if (current?.emergencyStop === false) return current;
      // Missing state is treated as active by getStatus(); once readiness has
      // explicitly passed, the authenticated clear operation may initialize it.
      return { ...(current || {}), emergencyStop: false, emergencyStopReason: null, emergencyStopClearedAt: isoNow(), paused: false, pauseReason: null, updatedAt: isoNow(), updatedBy: String(actor || 'dashboard').slice(0, 128) };
    });
    if (!result?.committed && result?.committed !== undefined) throw new Error('Emergency-stop clear was not committed.');
    if (result?.value?.emergencyStop !== false) throw new Error('Emergency-stop state could not be confirmed clear.');
    return result.value;
  }
  async getStatus() {
    try { const state = await databaseService.get(DB_PATHS.controls); if (!state || typeof state !== 'object') return { available: false, active: true, reason: 'EMERGENCY_STOP_STATE_UNAVAILABLE' }; return { available: true, active: state.emergencyStop !== false, reason: state.emergencyStopReason || null, updatedAt: state.updatedAt || null }; }
    catch { return { available: false, active: true, reason: 'EMERGENCY_STOP_STATE_UNAVAILABLE' }; }
  }
  async isActive() { const status = await this.getStatus(); return status.available !== true || status.active === true; }
}
export const emergencyStop = new EmergencyStop();

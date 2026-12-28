// ===============================================
// File: src/controls/emergency-stop.js
// Purpose: Fail-closed stop preventing new analysis and simulation activity.
// ===============================================
import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
export class EmergencyStop {
  async activate(reason, actor = 'system') {
    const safeReason = String(reason || 'Emergency stop activated').trim();
    const result = await databaseService.transaction(DB_PATHS.controls, current => ({ ...(current || {}), enabled: false, emergencyStop: true, emergencyStopReason: safeReason, paused: true, pauseReason: safeReason, updatedAt: new Date().toISOString(), updatedBy: actor }));
    return result.value;
  }
  async clear({ actor = 'dashboard', readinessCheck } = {}) {
    if (typeof readinessCheck !== 'function') throw new Error('A readinessCheck function is required before clearing emergency stop.');
    const ready = await readinessCheck(); if (!ready) throw new Error('System is not ready; emergency stop remains active.');
    const result = await databaseService.transaction(DB_PATHS.controls, current => ({ ...(current || {}), emergencyStop: false, emergencyStopReason: null, paused: false, pauseReason: null, updatedAt: new Date().toISOString(), updatedBy: actor }));
    return result.value;
  }
  async isActive() { const state = await databaseService.get(DB_PATHS.controls) || {}; return state.emergencyStop === true; }
}
export const emergencyStop = new EmergencyStop();

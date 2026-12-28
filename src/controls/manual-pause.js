// ===============================================
// File: src/controls/manual-pause.js
// Purpose: Store pause state, reason and optional UTC expiry.
// ===============================================
import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
export class ManualPause {
  async pause(reason, { expiresAt = null, actor = 'dashboard' } = {}) {
    if (typeof reason !== 'string' || !reason.trim()) throw new Error('A pause reason is required.');
    if (expiresAt !== null && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())) throw new Error('expiresAt must be a future ISO-compatible timestamp.');
    const result = await databaseService.transaction(DB_PATHS.controls, current => ({ ...(current || {}), paused: true, pauseReason: reason.trim(), pauseExpiresAt: expiresAt, updatedAt: new Date().toISOString(), updatedBy: actor }));
    return result.value;
  }
  async resume(actor = 'dashboard') { const result = await databaseService.transaction(DB_PATHS.controls, current => ({ ...(current || {}), paused: false, pauseReason: null, pauseExpiresAt: null, updatedAt: new Date().toISOString(), updatedBy: actor })); return result.value; }
  async getState() { const controls = await databaseService.get(DB_PATHS.controls) || {}; if (controls.paused && controls.pauseExpiresAt && Date.parse(controls.pauseExpiresAt) <= Date.now()) return this.resume('pause-expiry'); return { paused: controls.paused === true, reason: controls.pauseReason || null, expiresAt: controls.pauseExpiresAt || null }; }
}
export const manualPause = new ManualPause();

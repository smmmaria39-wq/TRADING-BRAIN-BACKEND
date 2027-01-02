// ===============================================
// File: src/controls/bot.controller.js
// Purpose: Coordinate safe dashboard control operations and readiness checks.
// ===============================================
import { botSwitch } from './bot.switch.js';
import { manualPause } from './manual-pause.js';
import { emergencyStop } from './emergency-stop.js';
import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
import { environment } from '../config/environment.js';
export class BotController {
  constructor({ readinessCheck } = {}) { this.readinessCheck = readinessCheck; }
  async status() {
    const [controlsValue, settingsValue, pause] = await Promise.all([databaseService.get(DB_PATHS.controls), databaseService.get(DB_PATHS.brainSettings), manualPause.getState()]);
    const controls = controlsValue && typeof controlsValue === 'object' ? controlsValue : {};
    const settings = settingsValue && typeof settingsValue === 'object' ? settingsValue : {};
    return { mode: environment.defaultMode, enabled: settings.enabled === true && controls.enabled !== false, paused: controls.paused === true || pause.paused, pauseReason: controls.pauseReason || pause.reason, pauseExpiresAt: controls.pauseExpiresAt || pause.expiresAt, emergencyStop: controls.emergencyStop !== false, emergencyStopReason: controls.emergencyStopReason || (controls.emergencyStop === false ? null : 'EMERGENCY_STOP_STATE_UNCONFIRMED') };
  }
  async enable(actor = 'dashboard') {
    if (await emergencyStop.isActive()) throw new Error('Cannot enable while emergency stop is active.');
    if (typeof this.readinessCheck !== 'function' || !(await this.readinessCheck())) throw new Error('Readiness check failed; analysis remains disabled.');
    await botSwitch.enable(actor); return this.status();
  }
  async disable(actor = 'dashboard') { await botSwitch.disable(actor); return this.status(); }
  async pause(reason, options) { await manualPause.pause(reason, options); return this.status(); }
  async resume(actor = 'dashboard') {
    if (await emergencyStop.isActive()) throw new Error('Clear emergency stop through the readiness-gated operation first.');
    if (typeof this.readinessCheck !== 'function' || !(await this.readinessCheck())) throw new Error('Readiness check failed; system remains paused.');
    await manualPause.resume(actor); return this.status();
  }
  async stop(reason, actor = 'dashboard') { await emergencyStop.activate(reason, actor); return this.status(); }
  async clearStop(actor = 'dashboard') { await emergencyStop.clear({ actor, readinessCheck: this.readinessCheck }); return this.status(); }
}
export const botController = new BotController();

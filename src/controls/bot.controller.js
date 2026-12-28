// ===============================================
// File: src/controls/bot.controller.js
// Purpose: Coordinate safe dashboard control operations and readiness checks.
// ===============================================
import { botSwitch } from './bot.switch.js';
import { manualPause } from './manual-pause.js';
import { emergencyStop } from './emergency-stop.js';
import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
export class BotController {
  constructor({ readinessCheck } = {}) { this.readinessCheck = readinessCheck; }
  async status() {
    const [controls, enabled] = await Promise.all([databaseService.get(DB_PATHS.controls), botSwitch.getState()]);
    const pause = await manualPause.getState();
    return { mode: 'PAPER', enabled, paused: pause.paused, pauseReason: pause.reason, pauseExpiresAt: pause.expiresAt, emergencyStop: controls?.emergencyStop === true, emergencyStopReason: controls?.emergencyStopReason || null };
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

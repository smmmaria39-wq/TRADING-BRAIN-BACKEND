// ===============================================
// File: src/controls/bot.switch.js
// Purpose: Persist and enforce the analysis enabled/disabled switch.
// ===============================================
import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
export class BotSwitch {
  async getState() { const controls = await databaseService.get(DB_PATHS.controls) || {}; return controls.enabled === true; }
  async setEnabled(enabled, actor = 'system') { if (typeof enabled !== 'boolean') throw new TypeError('enabled must be boolean.'); const result = await databaseService.transaction(DB_PATHS.controls, current => ({ ...(current || {}), enabled, updatedAt: new Date().toISOString(), updatedBy: actor })); return result.value; }
  async enable(actor) { return this.setEnabled(true, actor); }
  async disable(actor) { return this.setEnabled(false, actor); }
}
export const botSwitch = new BotSwitch();

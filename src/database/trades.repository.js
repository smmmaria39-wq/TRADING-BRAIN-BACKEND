// ===============================================
// File: src/database/trades.repository.js
// Purpose: Store and retrieve paper-only virtual positions and trade history.
// ===============================================
import { databaseService } from './database.service.js';
import { paths, DB_PATHS } from './database.schema.js';
export const tradesRepository = Object.freeze({
  savePosition(positionId, position) { return databaseService.set(paths.virtualPosition(positionId), { ...position, positionId, updatedAt: new Date().toISOString(), mode: 'PAPER' }); },
  getPosition(positionId) { return databaseService.get(paths.virtualPosition(positionId)); },
  async listPositions({ status, limit = 200 } = {}) { const value = await databaseService.get(paths.virtualPositions); return Object.values(value || {}).filter(p => !status || p.status === status).sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, limit); },
  saveVirtualAccount(account) { return databaseService.set(DB_PATHS.virtualAccount, { ...account, mode: 'PAPER', updatedAt: new Date().toISOString() }); },
  getVirtualAccount() { return databaseService.get(DB_PATHS.virtualAccount); }
});

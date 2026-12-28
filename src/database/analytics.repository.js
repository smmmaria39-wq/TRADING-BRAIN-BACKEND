// ===============================================
// File: src/database/analytics.repository.js
// Purpose: Read and write aggregated paper-simulation analytics.
// ===============================================
import { databaseService } from './database.service.js';
import { paths, DB_PATHS } from './database.schema.js';
export const analyticsRepository = Object.freeze({
  saveAggregate(period, key, aggregate) { return databaseService.set(paths.analytics(period, key), { ...aggregate, period, key, mode: 'PAPER', updatedAt: new Date().toISOString() }); },
  getAggregate(period, key) { return databaseService.get(paths.analytics(period, key)); },
  getPerformanceSummary() { return databaseService.get(DB_PATHS.performanceSummary); },
  savePerformanceSummary(summary) { return databaseService.set(DB_PATHS.performanceSummary, { ...summary, mode: 'PAPER', updatedAt: new Date().toISOString() }); }
});

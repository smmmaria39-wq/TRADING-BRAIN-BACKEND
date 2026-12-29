// ===============================================
// File: src/services/notification.service.js
// Purpose: Persist dashboard activity for connector, market-data,
//          analysis, controls and paper-simulation events.
// ===============================================

import { databaseService } from '../database/database.service.js';

const TYPES = new Set([
  'CONNECTOR_REGISTERED',
  'CONNECTOR_OFFLINE',
  'MARKET_DATA_RECEIVED',
  'ANALYSIS_COMPLETED',
  'SYSTEM_PAUSED',
  'SYSTEM_NOT_READY',
  'SIMULATION_EVENT',
  'RISK_BLOCK',
  'SYSTEM_ERROR'
]);

export class NotificationService {
  constructor({ database = databaseService } = {}) {
    this.database = database;
  }

  async create({ type, title, message, severity = 'INFO', metadata = {} } = {}) {
    if (!TYPES.has(type)) throw new Error('Unsupported notification type.');
    if (!title || !message) throw new Error('Notification title and message are required.');

    const item = {
      type,
      category: type.startsWith('CONNECTOR') ? 'CONNECTOR' :
        type.startsWith('ANALYSIS') ? 'ANALYSIS' :
        type.startsWith('MARKET') ? 'MARKET_DATA' : 'SYSTEM',
      title: String(title),
      message: String(message),
      severity: String(severity).toUpperCase(),
      metadata,
      mode: 'PAPER',
      read: false,
      createdAt: new Date().toISOString()
    };

    const result = await this.database.push('notifications', item);
    return { notificationId: result.key, ...item };
  }

  connectorRegistered(connectorId) {
    return this.create({
      type: 'CONNECTOR_REGISTERED',
      title: 'MT5 connector registered',
      message: `Connector ${connectorId} registered successfully.`,
      metadata: { connectorId }
    });
  }

  connectorOffline(connectorId) {
    return this.create({
      type: 'CONNECTOR_OFFLINE',
      title: 'Connector offline',
      message: 'A market-data connector heartbeat is stale.',
      severity: 'WARNING',
      metadata: { connectorId }
    });
  }

  analysisCompleted(symbol, metadata = {}) {
    return this.create({
      type: 'ANALYSIS_COMPLETED',
      title: 'Market analysis updated',
      message: `Descriptive PAPER-mode analysis updated for ${symbol}.`,
      metadata: { symbol, ...metadata }
    });
  }

  marketDataReceived(symbol, timeframe, count) {
    return this.create({
      type: 'MARKET_DATA_RECEIVED',
      title: 'Market data received',
      message: `${count} completed ${timeframe} candles received for ${symbol}.`,
      metadata: { symbol, timeframe, count }
    });
  }

  systemPaused(reason) {
    return this.create({
      type: 'SYSTEM_PAUSED',
      title: 'Simulation paused',
      message: String(reason),
      severity: 'WARNING'
    });
  }

  riskBlocked(reasons, metadata = {}) {
    return this.create({
      type: 'RISK_BLOCK',
      title: 'Paper simulation blocked',
      message: 'A configured safety or risk gate blocked the simulation event.',
      severity: 'WARNING',
      metadata: { reasons, ...metadata }
    });
  }
}

export const notificationService = new NotificationService();
export default notificationService;


// ===============================================
// File: src/database/connector.repository.js
// Purpose: Persist and retrieve registered MT5 connector
//          identities and their operational status.
// ===============================================

import { databaseService } from './database.service.js';
import { paths } from './database.schema.js';

function validateConnectorId(connectorId) {
  const id = String(connectorId ?? '').trim();

  if (!id || id.length > 128 || /[.#$\[\]/]/.test(id)) {
    throw new Error('Invalid connector ID.');
  }

  return id;
}

export const connectorRepository = Object.freeze({

  async saveConnector(connectorId, connectorData) {
    const id = validateConnectorId(connectorId);

    if (
      !connectorData ||
      typeof connectorData !== 'object' ||
      Array.isArray(connectorData)
    ) {
      throw new TypeError('Connector data must be an object.');
    }

    const record = {
      ...connectorData,
      connectorId: id,
      updatedAt: new Date().toISOString()
    };

    await databaseService.set(paths.connector(id), record);

    return record;
  },

  async getConnector(connectorId) {
    const id = validateConnectorId(connectorId);

    return databaseService.get(paths.connector(id));
  },

  async listConnectors() {
    const value = await databaseService.get('connector');
    return Object.values(value || {})
      .filter(item => item && typeof item === 'object')
      .sort((a, b) => String(b.lastHeartbeatAt || b.updatedAt || '')
        .localeCompare(String(a.lastHeartbeatAt || a.updatedAt || '')));
  },

  async updateConnector(connectorId, updates) {
    const id = validateConnectorId(connectorId);

    if (
      !updates ||
      typeof updates !== 'object' ||
      Array.isArray(updates)
    ) {
      throw new TypeError('Connector updates must be an object.');
    }

    const existing = await databaseService.get(paths.connector(id));

    if (!existing) {
      throw new Error('Connector is not registered.');
    }

    const record = {
      ...existing,
      ...updates,
      connectorId: id,
      updatedAt: new Date().toISOString()
    };

    await databaseService.set(paths.connector(id), record);

    return record;
  }

});

export default connectorRepository;

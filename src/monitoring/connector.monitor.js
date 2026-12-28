// ===============================================
// File: src/monitoring/connector.monitor.js
// Purpose: Track connector identity, version and lifecycle without requesting trading actions.
// ===============================================


export class ConnectorMonitor {
  constructor({ connectorRepository } = {}) { if (!connectorRepository) throw new TypeError('connectorRepository is required.'); this.repository = connectorRepository; }
  async getState(connectorId) {
    const item = await this.repository.getConnector(connectorId);
    if (!item) return { connectorId, state: 'UNKNOWN', registered: false };
    const state = item.disabled === true ? 'DISABLED' : item.lastHeartbeatAt ? 'REGISTERED' : 'AWAITING_HEARTBEAT';
    return { connectorId, state, registered: true, version: item.version || null, terminalStatus: item.terminalStatus || null, registeredAt: item.registeredAt || null, lastHeartbeatAt: item.lastHeartbeatAt || null };
  }
}
export default ConnectorMonitor;

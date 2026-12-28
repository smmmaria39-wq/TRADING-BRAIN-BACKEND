// ===============================================
// File: src/monitoring/heartbeat.monitor.js
// Purpose: Detect stale or missing connector heartbeat records using an explicit freshness limit.
// ===============================================


export class HeartbeatMonitor {
  constructor({ connectorRepository, maxAgeMs } = {}) {
    if (!connectorRepository || typeof connectorRepository.getConnector !== 'function') throw new TypeError('connectorRepository.getConnector is required.');
    if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) throw new Error('A positive maxAgeMs must be explicitly configured.');
    this.repository = connectorRepository; this.maxAgeMs = maxAgeMs;
  }
  async inspect(connectorId, now = Date.now()) {
    const connector = await this.repository.getConnector(connectorId);
    const timestamp = Date.parse(connector?.lastHeartbeatAt || '');
    const ageMs = Number.isFinite(timestamp) ? Math.max(0, now - timestamp) : null;
    const online = ageMs !== null && ageMs <= this.maxAgeMs;
    return { connectorId, state: !connector ? 'UNKNOWN' : online ? 'ONLINE' : 'STALE', online, ageMs, lastHeartbeatAt: connector?.lastHeartbeatAt || null, checkedAt: new Date(now).toISOString() };
  }
}
export default HeartbeatMonitor;

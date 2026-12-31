// ===============================================
// File: src/execution/execution.acknowledgement.js
// Purpose: Validate connector preflight/acknowledgement and broker result messages.
// ===============================================
const ACK_TYPES = Object.freeze(['DATA_ACKNOWLEDGEMENT', 'HEALTH_ACKNOWLEDGEMENT', 'PREFLIGHT_ACKNOWLEDGEMENT', 'EXECUTION_RESULT']);
const FORBIDDEN_KEYS = new Set(['password', 'privateKey', 'accessToken', 'authorization', 'connectorSecret']);
function containsSecretKey(value) { if (!value || typeof value !== 'object') return false; for (const [key, child] of Object.entries(value)) { const normalized = key.replace(/[-_]/g, '').toLowerCase(); if (['password', 'privatekey', 'accesstoken', 'authorization', 'connectorsecret', 'secretkey'].includes(normalized)) return true; if (containsSecretKey(child)) return true; } return false; }
export class ExecutionAcknowledgement {
  constructor({ tracker, connectorService, mode = 'PAPER' } = {}) { if (!tracker?.transition) throw new TypeError('Acknowledgement processor requires tracker.'); this.tracker = tracker; this.connectorService = connectorService; this.mode = mode; }
  async process(message, authenticatedConnectorId = null) {
    if (!message || !ACK_TYPES.includes(message.type)) throw new Error('Unsupported acknowledgement type.');
    if (authenticatedConnectorId && message.connectorId !== authenticatedConnectorId) throw new Error('Acknowledgement connector identity mismatch.');
    if (containsSecretKey(message)) throw new Error('Credentials and secrets must not be included in acknowledgement payloads.');
    if (message.fill || message.executionPrice || message.positionTicket) {
      if (message.type !== 'EXECUTION_RESULT') throw new Error('Broker fill information is only accepted through EXECUTION_RESULT.');
    }
    if (message.type === 'HEALTH_ACKNOWLEDGEMENT' && this.connectorService?.recordHealth) await this.connectorService.recordHealth(message.connectorId, message.payload || {});
    if (message.type === 'PREFLIGHT_ACKNOWLEDGEMENT') {
      const next = message.accepted === true ? 'SUBMITTED' : 'REJECTED';
      return this.tracker.transition(message.connectorId, message.commandId, next, { acknowledgement: { type: message.type, accepted: message.accepted === true, reason: String(message.reason || '').slice(0, 500), receivedAt: new Date().toISOString() }, reason: 'CONNECTOR_PREFLIGHT' });
    }
    if (message.type === 'EXECUTION_RESULT') {
      const statusMap = { ACCEPTED: 'ACCEPTED', FILLED: 'FILLED', REJECTED: 'REJECTED', UNKNOWN: 'UNKNOWN' };
      const nextState = statusMap[String(message.resultStatus || '').toUpperCase()];
      if (!nextState) throw new Error('Execution result status is invalid.');
      if (message.mode !== this.mode) throw new Error('Execution result mode mismatch.');
      if (!message.accountId || !message.brokerResult || typeof message.brokerResult !== 'object') throw new Error('Account-bound broker result is required.');
      return this.tracker.transition(message.connectorId, message.commandId, nextState, { acknowledgement: { type: message.type, receivedAt: new Date().toISOString() }, brokerResult: message.brokerResult, accountId: message.accountId, reason: 'BROKER_RESULT_RECEIVED' });
    }
    return this.tracker.transition(message.connectorId, message.commandId, 'ACKNOWLEDGED', { acknowledgedAt: new Date().toISOString(), acknowledgementType: message.type, acknowledgementPayload: message.payload || {} });
  }
}
export default ExecutionAcknowledgement;

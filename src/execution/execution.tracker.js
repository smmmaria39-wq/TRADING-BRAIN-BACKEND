// ===============================================
// File: src/execution/execution.tracker.js
// Purpose: Validate and timestamp protocol/trade command state transitions.
// ===============================================
import { COMMAND_STATES } from './command.validator.js';
const EVENT_STATES = Object.freeze(['PENDING', 'SENT', 'ACKNOWLEDGED', 'EXPIRED', 'FAILED']);
const TRANSITIONS = Object.freeze({
  CREATED: ['READY', 'REJECTED', 'EXPIRED'], READY: ['CLAIMED', 'REJECTED', 'EXPIRED'], CLAIMED: ['SUBMITTED', 'REJECTED', 'UNKNOWN', 'EXPIRED'],
  SUBMITTED: ['ACCEPTED', 'FILLED', 'REJECTED', 'UNKNOWN'], ACCEPTED: ['FILLED', 'REJECTED', 'UNKNOWN', 'RECONCILED'],
  FILLED: ['RECONCILED'], UNKNOWN: ['RECONCILED', 'REJECTED', 'FILLED'], REJECTED: ['RECONCILED'], EXPIRED: [], RECONCILED: [], CANCELED: []
});
export class ExecutionTracker {
  constructor({ repository, clock = () => Date.now() } = {}) { if (!repository?.updateCommand || !repository?.getCommand) throw new TypeError('ExecutionTracker requires repository.getCommand and updateCommand.'); this.repository = repository; this.clock = clock; }
  async transition(connectorId, commandId, nextState, metadata = {}) {
    const current = await this.repository.getCommand(connectorId, commandId);
    if (!current) throw new Error('Command not found.');
    const now = this.clock(); const isTrade = Boolean(current.commandType);
    const allowedStates = isTrade ? COMMAND_STATES : EVENT_STATES;
    if (!allowedStates.includes(nextState)) throw new Error('Unsupported command lifecycle state.');
    if (isTrade && !(TRANSITIONS[current.status] || []).includes(nextState)) throw new Error(`Invalid command transition ${current.status} -> ${nextState}.`);
    if (!isTrade && ['ACKNOWLEDGED', 'EXPIRED', 'FAILED'].includes(current.status)) throw new Error('Terminal protocol event cannot transition.');
    if (Date.parse(current.expiresAt) <= now && !['EXPIRED', 'RECONCILED'].includes(nextState)) throw new Error('Expired command cannot advance without reconciliation.');
    if (metadata.connectorId && metadata.connectorId !== connectorId) throw new Error('Connector identity cannot be changed during transition.');
    if (metadata.accountId && current.accountId && metadata.accountId !== current.accountId) throw new Error('Account identity cannot be changed during transition.');
    const at = new Date(now).toISOString();
    const permittedMetadata = new Set(['reason', 'acknowledgement', 'brokerResult', 'acknowledgedAt', 'acknowledgementType', 'acknowledgementPayload', 'claim', 'reconciliation', 'reconciledAt', 'result', 'actualVolume', 'actualPrice']);
    const safeMetadata = Object.fromEntries(Object.entries(metadata).filter(([key]) => permittedMetadata.has(key)));
    const updated = { ...current, ...safeMetadata, status: nextState, updatedAt: at, stateHistory: [...(current.stateHistory || []), { state: nextState, at, reason: String(metadata.reason || 'STATE_TRANSITION').slice(0, 200) }] };
    if (nextState === 'CLAIMED') updated.attemptCount = Number(current.attemptCount || 0) + 1;
    await this.repository.updateCommand(connectorId, commandId, updated);
    return updated;
  }
}
export default ExecutionTracker;

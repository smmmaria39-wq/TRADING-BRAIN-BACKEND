// ===============================================
// File: src/execution/execution.reconciliation.js
// Purpose: Reconcile command outcomes without blindly retrying UNKNOWN submits.
// ===============================================
export class ExecutionReconciliation {
  constructor({ eventRepository, connectorRepository, commandRepository = eventRepository, brokerStateProvider = null } = {}) {
    if (!eventRepository?.listPendingEvents && !commandRepository?.listCommands) throw new TypeError('Reconciliation requires a durable command/event repository.');
    if (!connectorRepository?.getConnector) throw new TypeError('Reconciliation requires connectorRepository.getConnector.');
    this.events = eventRepository; this.commands = commandRepository; this.connectors = connectorRepository; this.brokerStateProvider = brokerStateProvider;
  }
  async reconcileConnector(connectorId, { now = Date.now(), accountId = null, mode = null } = {}) {
    const connector = await this.connectors.getConnector(connectorId);
    if (!connector || connector.disabled === true) return { consistent: false, connectorId, reason: connector ? 'CONNECTOR_DISABLED' : 'CONNECTOR_NOT_FOUND', checks: [] };
    if (accountId && connector.accountId !== accountId) return { consistent: false, connectorId, reason: 'ACCOUNT_BINDING_MISMATCH', checks: [] };
    if (mode && connector.mode !== mode) return { consistent: false, connectorId, reason: 'MODE_MISMATCH', checks: [] };
    let pending = [];
    if (this.commands?.listCommands) pending = await this.commands.listCommands(connectorId);
    else if (this.events?.listPendingEvents) pending = await this.events.listPendingEvents(connectorId);
    const checks = [];
    for (const item of pending || []) {
      if (item.commandType && item.status === 'UNKNOWN') {
        if (typeof this.brokerStateProvider !== 'function') {
          checks.push({ commandId: item.commandId, consistent: false, reason: 'UNKNOWN_REQUIRES_BROKER_RECONCILIATION', retryAllowed: false });
          continue;
        }
        const brokerState = await this.brokerStateProvider({ connectorId, accountId: item.accountId, mode: item.mode, command: item });
        const matches = brokerState?.reconciled === true && brokerState.commandId === item.commandId && brokerState.accountId === item.accountId;
        checks.push({ commandId: item.commandId, consistent: matches, reason: matches ? 'BROKER_STATE_RECONCILED' : 'BROKER_STATE_UNRESOLVED', retryAllowed: false, brokerState: matches ? brokerState : undefined });
        continue;
      }
      const expired = Number.isFinite(Date.parse(item.expiresAt)) && Date.parse(item.expiresAt) <= now;
      checks.push({ commandId: item.commandId, consistent: !expired && ['ACKNOWLEDGED', 'RECONCILED', 'FILLED'].includes(item.status), reason: expired ? 'COMMAND_EXPIRED' : 'AWAITING_OR_REQUIRES_RECONCILIATION', retryAllowed: false });
    }
    return { consistent: checks.every(check => check.consistent), connectorId, checkedAt: new Date(now).toISOString(), connectorVersion: connector.version ?? null, accountId: connector.accountId ?? null, mode: connector.mode ?? null, pendingCount: checks.length, checks };
  }
}
export default ExecutionReconciliation;

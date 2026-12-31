// ===============================================
// File: src/execution/execution.manager.js
// Purpose: Coordinate simulation separately from risk-approved broker commands.
// ===============================================
export class ExecutionManager {
  constructor({ commandManager, tracker, acknowledgementProcessor, reconciliation, mode = 'PAPER' } = {}) {
    if (!commandManager || !tracker || !acknowledgementProcessor || !reconciliation) throw new TypeError('ExecutionManager requires all protocol collaborators.');
    if (!['PAPER', 'DEMO', 'LIVE'].includes(mode)) throw new Error('Unsupported execution mode.');
    this.commands = commandManager; this.tracker = tracker; this.acknowledgements = acknowledgementProcessor; this.reconciliation = reconciliation; this.mode = mode;
  }
  createSimulationEvent(input) { if (this.mode !== 'PAPER') throw new Error('PAPER simulation events cannot be used as DEMO/LIVE broker execution.'); return this.commands.create({ ...input, type: 'SIMULATION_EVENT' }); }
  createConnectorStatusMessage(input) { if (!['STATUS_REQUEST', 'HEARTBEAT'].includes(input.type)) throw new Error('Only status and heartbeat protocol messages are allowed here.'); return this.commands.create(input); }
  createApprovedTradeCommand(input) { if (this.mode === 'PAPER') throw new Error('Broker command creation is prohibited in PAPER mode.'); return this.commands.createTradeCommand(input); }
  processAcknowledgement(message, connectorId) { return this.acknowledgements.process(message, connectorId); }
  reconcileConnector(connectorId, options) { return this.reconciliation.reconcileConnector(connectorId, options); }
}
export default ExecutionManager;

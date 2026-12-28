// ===============================================
// File: src/execution/execution.manager.js
// Purpose: Coordinate internal PAPER simulation events and protocol tracking; never execute broker orders.
// ===============================================

export class ExecutionManager {
  constructor({commandManager,tracker,acknowledgementProcessor,reconciliation}={}){if(!commandManager||!tracker||!acknowledgementProcessor||!reconciliation)throw new TypeError('ExecutionManager requires all protocol collaborators.');this.commands=commandManager;this.tracker=tracker;this.acknowledgements=acknowledgementProcessor;this.reconciliation=reconciliation;}
  createSimulationEvent(input){return this.commands.create({...input,type:'SIMULATION_EVENT'});}
  createConnectorStatusMessage(input){if(!['STATUS_REQUEST','HEARTBEAT'].includes(input.type))throw new Error('Only status and heartbeat protocol messages are allowed here.');return this.commands.create(input);}
  processAcknowledgement(message){return this.acknowledgements.process(message);}
  reconcileConnector(connectorId,options){return this.reconciliation.reconcileConnector(connectorId,options);}
}
export default ExecutionManager;

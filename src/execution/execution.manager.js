// Orchestrates virtual PAPER command flow; never submits broker orders.
export class ExecutionManager{constructor({commandManager,tracker,acknowledgementProcessor,reconciliation,mode='PAPER'}={}){if(!commandManager||!tracker||!acknowledgementProcessor||!reconciliation)throw new TypeError('ExecutionManager requires all collaborators.');if(!['PAPER','DEMO','LIVE'].includes(mode))throw new Error('Unsupported mode.');this.commands=commandManager;this.tracker=tracker;this.acknowledgements=acknowledgementProcessor;this.reconciliation=reconciliation;this.mode=mode;}
 createSimulationCommand(input){if(this.mode!=='PAPER')throw new Error('PAPER simulation is disabled outside PAPER mode.');return this.commands.createSimulationCommand(input);}
 createSimulationEvent(input){if(this.mode!=='PAPER')throw new Error('Simulation events are PAPER-only.');return this.commands.create({...input,type:'SIMULATION_EVENT'});}
 createConnectorStatusMessage(input){if(!['STATUS_REQUEST','HEARTBEAT'].includes(input?.type))throw new Error('Unsupported status message.');return this.commands.create(input);}
 createApprovedTradeCommand(){throw new Error('Broker-order execution is disabled in this workflow.');}
 processAcknowledgement(message,connectorId){return this.acknowledgements.process(message,connectorId);}
 reconcileConnector(connectorId,options){return this.reconciliation.reconcileConnector(connectorId,options);}}
export default ExecutionManager;

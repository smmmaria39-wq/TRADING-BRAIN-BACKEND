// ===============================================
// File: src/execution/execution.reconciliation.js
// Purpose: Check consistency of simulation events and connector data without broker execution.
// ===============================================

export class ExecutionReconciliation {
  constructor({eventRepository,connectorRepository}={}){if(!eventRepository?.listPendingEvents||!connectorRepository?.getConnector)throw new TypeError('Reconciliation requires event and connector repositories.');this.events=eventRepository;this.connectors=connectorRepository;}
  async reconcileConnector(connectorId,{now=Date.now()}={}){const connector=await this.connectors.getConnector(connectorId);if(!connector)return {consistent:false,connectorId,reason:'CONNECTOR_NOT_FOUND',checks:[]};const pending=await this.events.listPendingEvents(connectorId);const checks=pending.map(event=>({commandId:event.commandId,consistent:Date.parse(event.expiresAt)>now,reason:Date.parse(event.expiresAt)<=now?'EVENT_EXPIRED':'AWAITING_ACKNOWLEDGEMENT'}));return {consistent:checks.every(c=>c.consistent),connectorId,checkedAt:new Date(now).toISOString(),connectorVersion:connector.version??null,pendingCount:checks.length,checks};}
}
export default ExecutionReconciliation;

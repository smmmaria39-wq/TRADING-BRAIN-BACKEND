// ===============================================
// File: src/execution/execution.tracker.js
// Purpose: Track internal simulation event lifecycle and protocol acknowledgements.
// ===============================================

const STATES=Object.freeze(['PENDING','SENT','ACKNOWLEDGED','EXPIRED','FAILED']);
export class ExecutionTracker {
  constructor({repository,clock=()=>Date.now()}={}){if(!repository?.updateCommand)throw new TypeError('ExecutionTracker requires repository.updateCommand.');this.repository=repository;this.clock=clock;}
  async transition(connectorId,commandId,nextState,metadata={}){
    if(!STATES.includes(nextState))throw new Error('Unsupported event lifecycle state.');
    const current=await this.repository.getCommand(connectorId,commandId);if(!current)throw new Error('Protocol event not found.');
    if(['ACKNOWLEDGED','EXPIRED','FAILED'].includes(current.status))throw new Error('Terminal protocol event cannot transition.');
    if(Date.parse(current.expiresAt)<=this.clock()&&nextState!=='EXPIRED')throw new Error('Expired protocol event cannot advance.');
    const updated={...current,...metadata,status:nextState,updatedAt:new Date(this.clock()).toISOString()};
    await this.repository.updateCommand(connectorId,commandId,updated);return updated;
  }
}
export default ExecutionTracker;

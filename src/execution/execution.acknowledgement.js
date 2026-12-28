// ===============================================
// File: src/execution/execution.acknowledgement.js
// Purpose: Process connector data and health acknowledgements; never interpret broker fills.
// ===============================================

const ACK_TYPES=Object.freeze(['DATA_ACKNOWLEDGEMENT','HEALTH_ACKNOWLEDGEMENT']);
export class ExecutionAcknowledgement {
  constructor({tracker,connectorService}={}){if(!tracker?.transition)throw new TypeError('Acknowledgement processor requires tracker.');this.tracker=tracker;this.connectorService=connectorService;}
  async process(message){if(!message||!ACK_TYPES.includes(message.type))throw new Error('Only data and health acknowledgements are accepted.');if(message.fill||message.executionPrice||message.positionTicket)throw new Error('Broker fill information is outside this protocol.');
    if(message.type==='HEALTH_ACKNOWLEDGEMENT'&&this.connectorService?.recordHealth)await this.connectorService.recordHealth(message.connectorId,message.payload||{});
    return this.tracker.transition(message.connectorId,message.commandId,'ACKNOWLEDGED',{acknowledgedAt:new Date().toISOString(),acknowledgementType:message.type,acknowledgementPayload:message.payload||{}});
  }
}
export default ExecutionAcknowledgement;

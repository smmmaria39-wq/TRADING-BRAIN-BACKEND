// ===============================================
// File: src/execution/command.validator.js
// Purpose: Validate connector protocol events, expiry, IDs and allowed non-trading event types.
// ===============================================

export const ALLOWED_EVENT_TYPES = Object.freeze(['STATUS_REQUEST','HEARTBEAT','DATA_ACKNOWLEDGEMENT','HEALTH_ACKNOWLEDGEMENT','SIMULATION_EVENT']);
const validId = value => typeof value==='string' && value.trim().length>0 && value.length<=128 && !/[.#$\[\]/]/.test(value);
export function validateCommand(command,{now=Date.now(),maxClockSkewMs=30000}={}) {
  const errors=[];if(!command||typeof command!=='object'||Array.isArray(command))return {valid:false,errors:['Command must be an object.']};
  if(command.schemaVersion!==1)errors.push('Unsupported command schemaVersion.');
  if(!validId(command.commandId))errors.push('commandId is invalid.');
  if(!validId(command.connectorId))errors.push('connectorId is invalid.');
  if(!ALLOWED_EVENT_TYPES.includes(command.type))errors.push('Command type is not allowed.');
  if(!Number.isFinite(Date.parse(command.createdAt)))errors.push('createdAt must be a valid timestamp.');
  if(!Number.isFinite(Date.parse(command.expiresAt)))errors.push('expiresAt must be a valid timestamp.');
  else if(Date.parse(command.expiresAt)<=now)errors.push('Command has expired.');
  if(Number.isFinite(Date.parse(command.createdAt))&&Date.parse(command.createdAt)>now+maxClockSkewMs)errors.push('createdAt is too far in the future.');
  if(command.type==='SIMULATION_EVENT' && (!command.payload||typeof command.payload!=='object'))errors.push('SIMULATION_EVENT requires a structured payload.');
  if(command.action||command.order||command.volume||command.lotSize)errors.push('Broker execution instructions and live trade sizing are prohibited.');
  return {valid:errors.length===0,errors};
}
export default validateCommand;

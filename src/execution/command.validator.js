// ===============================================
// File: src/execution/command.validator.js
// Purpose: Validate versioned, time-limited, mode/account-bound commands.
// ===============================================
export const ALLOWED_EVENT_TYPES = Object.freeze(['STATUS_REQUEST', 'HEARTBEAT', 'DATA_ACKNOWLEDGEMENT', 'HEALTH_ACKNOWLEDGEMENT', 'SIMULATION_EVENT']);
export const ALLOWED_COMMAND_TYPES = Object.freeze(['OPEN', 'MODIFY_PROTECTION', 'PARTIAL_CLOSE', 'CLOSE']);
export const COMMAND_STATES = Object.freeze(['CREATED', 'READY', 'CLAIMED', 'SUBMITTED', 'ACCEPTED', 'FILLED', 'REJECTED', 'EXPIRED', 'UNKNOWN', 'RECONCILED', 'CANCELED']);
const validId = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 128 && !/[.#$\[\]/]/.test(value);
const validSymbol = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,32}$/.test(value);
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
export function validateCommand(command, { now = Date.now(), maxClockSkewMs = 30000, expectedConnectorId, expectedMode, expectedAccountId, allowTradeCommands = true } = {}) {
  const errors = [];
  if (!command || typeof command !== 'object' || Array.isArray(command)) return { valid: false, errors: ['Command must be an object.'] };
  if (command.schemaVersion !== 1) errors.push('Unsupported command schemaVersion.');
  if (!validId(command.commandId)) errors.push('commandId is invalid.');
  if (!validId(command.connectorId)) errors.push('connectorId is invalid.');
  if (expectedConnectorId && command.connectorId !== expectedConnectorId) errors.push('Command connector identity mismatch.');
  if (ALLOWED_EVENT_TYPES.includes(command.type)) {
    if (command.type === 'SIMULATION_EVENT' && (!command.payload || typeof command.payload !== 'object' || Array.isArray(command.payload))) errors.push('SIMULATION_EVENT requires a structured payload.');
    if (command.action || command.order || command.volume || command.lotSize) errors.push('Protocol events cannot contain broker execution instructions.');
  } else if (ALLOWED_COMMAND_TYPES.includes(command.commandType)) {
    if (!allowTradeCommands) errors.push('Trade commands are not enabled in this context.');
    if (!validId(command.idempotencyKey)) errors.push('idempotencyKey is required.');
    if (!MODES.has(command.mode)) errors.push('mode must be PAPER, DEMO or LIVE.');
    if (expectedMode && command.mode !== expectedMode) errors.push('Command mode mismatch.');
    if (!validId(command.accountId)) errors.push('accountId is required.');
    if (expectedAccountId && command.accountId !== expectedAccountId) errors.push('Command account binding mismatch.');
    if (!validId(command.decisionId) || !validId(command.positionIntentId)) errors.push('decisionId and positionIntentId are required.');
    if (!validSymbol(command.symbol)) errors.push('Trade command symbol is invalid.');
    if (command.commandType === 'OPEN') {
      if (!['BUY', 'SELL', 'LONG', 'SHORT'].includes(String(command.direction || '').toUpperCase())) errors.push('OPEN direction is invalid.');
      if (!Number.isFinite(command.volume) || command.volume <= 0 || !Number.isFinite(command.stopLoss) || command.stopLoss <= 0 || !Number.isFinite(command.takeProfit) || command.takeProfit <= 0) errors.push('OPEN requires approved volume, stopLoss and takeProfit.');
      if (typeof command.orderType !== 'string' || !command.orderType.trim()) errors.push('OPEN requires an explicit broker-supported orderType.');
    }
    if (command.commandType === 'MODIFY_PROTECTION' && !((Number.isFinite(command.stopLoss) && command.stopLoss > 0) || (Number.isFinite(command.takeProfit) && command.takeProfit > 0))) errors.push('MODIFY_PROTECTION requires at least one valid protective level.');
    if (['PARTIAL_CLOSE', 'CLOSE'].includes(command.commandType) && !validId(command.positionId)) errors.push('Close commands require positionId.');
    if (command.commandType === 'PARTIAL_CLOSE' && (!Number.isFinite(command.volume) || command.volume <= 0)) errors.push('PARTIAL_CLOSE requires an explicit positive volume.');
    if (command.riskApproval?.approved !== true || !validId(command.riskApproval?.policyVersion)) errors.push('A passing risk approval and policy version are required.');
    if (!validId(command.target?.connectorId) || command.target.connectorId !== command.connectorId || !validId(command.target?.accountId) || command.target.accountId !== command.accountId) errors.push('Command target must match connector and account identity.');
    if (!command.auditReason || typeof command.auditReason !== 'string' || command.auditReason.length > 1000) errors.push('A bounded auditReason is required.');
  } else errors.push('Command type is not allowed.');
  for (const field of ['createdAt', 'expiresAt']) if (!Number.isFinite(Date.parse(command[field]))) errors.push(`${field} must be a valid timestamp.`);
  if (Number.isFinite(Date.parse(command.expiresAt)) && Date.parse(command.expiresAt) <= now) errors.push('Command has expired.');
  if (Number.isFinite(Date.parse(command.createdAt)) && Date.parse(command.createdAt) > now + maxClockSkewMs) errors.push('createdAt is too far in the future.');
  if (command.commandType && !Number.isFinite(Date.parse(command.issuedAt))) errors.push('issuedAt must be a valid timestamp for trade commands.');
  if (command.commandType && !COMMAND_STATES.includes(command.status)) errors.push('Trade command lifecycle state is invalid.');
  return { valid: errors.length === 0, errors };
}
export default validateCommand;

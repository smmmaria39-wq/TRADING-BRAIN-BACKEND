// ===============================================
// File: src/execution/command.validator.js
// Purpose: Validate connector protocol and PAPER-only virtual simulation commands.
// ===============================================
import { getEnabledInstruments } from '../config/instruments.js';

export const ALLOWED_EVENT_TYPES = Object.freeze([
  'STATUS_REQUEST', 'HEARTBEAT', 'DATA_ACKNOWLEDGEMENT',
  'HEALTH_ACKNOWLEDGEMENT', 'SIMULATION_EVENT'
]);
// These describe virtual-position simulation intents only. They are never broker orders.
export const ALLOWED_COMMAND_TYPES = Object.freeze(['OPEN', 'MODIFY_PROTECTION', 'PARTIAL_CLOSE', 'CLOSE']);
export const COMMAND_STATES = Object.freeze([
  'CREATED', 'READY', 'CLAIMED', 'SUBMITTED', 'ACCEPTED',
  'FILLED', 'REJECTED', 'EXPIRED', 'UNKNOWN', 'RECONCILED', 'CANCELED'
]);
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
const validId = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 128 && !/[.#$\[\]/]/.test(value);
const validTimestamp = value => Number.isFinite(Date.parse(value));
const positive = value => Number.isFinite(value) && value > 0;
const forbiddenBrokerFields = [
  'orderType', 'brokerOrderType', 'brokerOrderId', 'brokerTicket',
  'brokerRequest', 'brokerPayload', 'brokerExecution', 'marketOrder'
];

export function validateCommand(command, {
  now = Date.now(), maxClockSkewMs = 30_000, maxCommandAgeMs = 15 * 60 * 1000,
  expectedConnectorId, expectedMode, expectedAccountId, allowTradeCommands = true
} = {}) {
  const errors = [];
  if (!command || typeof command !== 'object' || Array.isArray(command)) return { valid: false, errors: ['Command must be an object.'], code: 'INVALID_COMMAND' };
  if (command.schemaVersion !== 1) errors.push('UNSUPPORTED_SCHEMA_VERSION');
  if (!validId(command.commandId)) errors.push('INVALID_COMMAND_ID');
  if (!validId(command.connectorId)) errors.push('INVALID_CONNECTOR_ID');
  if (expectedConnectorId && command.connectorId !== expectedConnectorId) errors.push('CONNECTOR_IDENTITY_MISMATCH');
  if (!MODES.has(command.mode)) errors.push('INVALID_MODE');
  if (expectedMode && command.mode !== expectedMode) errors.push('MODE_MISMATCH');

  if (ALLOWED_EVENT_TYPES.includes(command.type)) {
    if (command.type === 'SIMULATION_EVENT' && (!command.payload || typeof command.payload !== 'object' || Array.isArray(command.payload))) errors.push('SIMULATION_PAYLOAD_REQUIRED');
    if (command.action || command.order || command.volume || command.lotSize || forbiddenBrokerFields.some(field => command[field] !== undefined)) errors.push('PROTOCOL_EVENT_CONTAINS_EXECUTION_INSTRUCTIONS');
  } else if (ALLOWED_COMMAND_TYPES.includes(command.commandType)) {
    if (!allowTradeCommands) errors.push('SIMULATION_COMMANDS_DISABLED');
    if (command.mode !== 'PAPER') errors.push('BROKER_ORDER_EXECUTION_OUT_OF_SCOPE');
    if (command.simulationOnly !== true || command.executionTarget !== 'VIRTUAL') errors.push('PAPER_SIMULATION_BINDING_REQUIRED');
    if (forbiddenBrokerFields.some(field => command[field] !== undefined)) errors.push('BROKER_ORDER_FIELDS_PROHIBITED');
    if (!validId(command.idempotencyKey)) errors.push('IDEMPOTENCY_KEY_REQUIRED');
    if (!validId(command.accountId)) errors.push('ACCOUNT_ID_REQUIRED');
    if (expectedAccountId && command.accountId !== expectedAccountId) errors.push('ACCOUNT_BINDING_MISMATCH');
    if (!validId(command.decisionId) || !validId(command.positionIntentId)) errors.push('DECISION_AND_POSITION_INTENT_REQUIRED');
    if (!getEnabledInstruments().includes(String(command.symbol || '').toUpperCase())) errors.push('UNSUPPORTED_SYMBOL');
    const direction = String(command.direction || '').toUpperCase();
    if (command.commandType === 'OPEN' && !['BUY', 'SELL', 'LONG', 'SHORT'].includes(direction)) errors.push('INVALID_OPEN_DIRECTION');
    if (command.commandType === 'OPEN' && (!positive(command.volume) || !positive(command.stopLoss) || !positive(command.takeProfit))) errors.push('OPEN_REQUIRES_POSITIVE_VOLUME_AND_PROTECTION');
    if (command.commandType === 'MODIFY_PROTECTION' && !(positive(command.stopLoss) || positive(command.takeProfit))) errors.push('PROTECTIVE_LEVEL_REQUIRED');
    if (['PARTIAL_CLOSE', 'CLOSE'].includes(command.commandType) && !validId(command.positionId)) errors.push('POSITION_ID_REQUIRED');
    if (command.commandType === 'PARTIAL_CLOSE' && !positive(command.volume)) errors.push('PARTIAL_CLOSE_VOLUME_INVALID');
    if (command.riskApproval?.approved !== true || !validId(command.riskApproval?.policyVersion)) errors.push('RISK_APPROVAL_REQUIRED');
    if (!validId(command.target?.connectorId) || command.target.connectorId !== command.connectorId || !validId(command.target?.accountId) || command.target.accountId !== command.accountId) errors.push('TARGET_IDENTITY_MISMATCH');
    if (typeof command.auditReason !== 'string' || !command.auditReason.trim() || command.auditReason.length > 1000) errors.push('AUDIT_REASON_REQUIRED');
    if (!COMMAND_STATES.includes(command.status)) errors.push('INVALID_COMMAND_STATE');
  } else {
    errors.push('COMMAND_TYPE_NOT_ALLOWED');
  }

  for (const field of ['createdAt', 'expiresAt']) if (!validTimestamp(command[field])) errors.push(`${field.toUpperCase()}_INVALID`);
  const createdAt = Date.parse(command.createdAt);
  const expiresAt = Date.parse(command.expiresAt);
  if (Number.isFinite(expiresAt) && expiresAt <= now) errors.push('COMMAND_EXPIRED');
  if (Number.isFinite(createdAt) && createdAt > now + maxClockSkewMs) errors.push('CREATED_AT_IN_FUTURE');
  if (Number.isFinite(createdAt) && now - createdAt > maxCommandAgeMs) errors.push('COMMAND_TOO_OLD');
  if (Number.isFinite(createdAt) && Number.isFinite(expiresAt) && expiresAt <= createdAt) errors.push('EXPIRY_MUST_FOLLOW_CREATION');
  if (command.commandType && !validTimestamp(command.issuedAt)) errors.push('ISSUED_AT_INVALID');
  if (command.commandType && Number.isFinite(Date.parse(command.issuedAt)) && Number.isFinite(createdAt) && Date.parse(command.issuedAt) < createdAt - maxClockSkewMs) errors.push('ISSUED_AT_PRECEDES_CREATION');

  return { valid: errors.length === 0, errors, code: errors.length ? errors[0] : null };
}

export default validateCommand;

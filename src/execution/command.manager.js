// ===============================================
// File: src/execution/command.manager.js
// Purpose: Create durable idempotent protocol events and risk-approved commands.
// ===============================================
import { randomUUID } from 'node:crypto';
import { validateCommand, ALLOWED_EVENT_TYPES, ALLOWED_COMMAND_TYPES } from './command.validator.js';

export class CommandManager {
  constructor({ repository, clock = () => Date.now(), mode = 'PAPER', commandTtlMs = 60000 } = {}) {
    if (!repository?.saveCommand || !repository?.getCommand || !repository?.updateCommand) throw new TypeError('CommandManager requires durable saveCommand, getCommand and updateCommand operations.');
    if (!['PAPER', 'DEMO', 'LIVE'].includes(mode)) throw new Error('Unsupported command mode.');
    this.repository = repository; this.clock = clock; this.mode = mode; this.commandTtlMs = commandTtlMs;
  }
  async create({ connectorId, type, payload = {}, ttlMs = this.commandTtlMs, correlationId = null, idempotencyKey } = {}) {
    if (!ALLOWED_EVENT_TYPES.includes(type)) throw new Error('Protocol event type is not allowed.');
    if (!Number.isInteger(ttlMs) || ttlMs < 1000) throw new RangeError('ttlMs must be at least 1000 milliseconds.');
    if (idempotencyKey && this.repository.findByIdempotencyKey) {
      const existing = await this.repository.findByIdempotencyKey(connectorId, idempotencyKey);
      if (existing) return existing;
    }
    const now = this.clock();
    const command = { schemaVersion: 1, commandId: randomUUID(), idempotencyKey: idempotencyKey || randomUUID(), connectorId, type, payload, correlationId, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + ttlMs).toISOString(), issuedAt: new Date(now).toISOString(), attemptCount: 0, status: 'PENDING', mode: this.mode };
    const check = validateCommand(command, { now, expectedConnectorId: connectorId, expectedMode: this.mode });
    if (!check.valid) throw new Error(`Invalid command: ${check.errors.join(' ')}`);
    if (this.repository.saveCommandIfAbsent) {
      const result = await this.repository.saveCommandIfAbsent(connectorId, command.commandId, command, command.idempotencyKey);
      if (result?.existing) return result.existing;
    } else await this.repository.saveCommand(connectorId, command.commandId, command);
    return command;
  }

  async createTradeCommand(input = {}) {
    const { commandType, connectorId, accountId, idempotencyKey, ttlMs = this.commandTtlMs } = input;
    if (!ALLOWED_COMMAND_TYPES.includes(commandType)) throw new Error('Unsupported trade command type.');
    if (this.mode === 'PAPER') throw new Error('Broker command creation is prohibited in PAPER mode; use the simulation pipeline.');
    if (!idempotencyKey || typeof idempotencyKey !== 'string') throw new Error('Idempotency key is required.');
    if (!input.riskApproval || input.riskApproval.approved !== true) throw new Error('Trade command requires explicit passing brain risk approval.');
    if (!this.repository.findByIdempotencyKey) throw new Error('Durable idempotency lookup is unavailable; command creation is blocked.');
    const existing = await this.repository.findByIdempotencyKey(connectorId, idempotencyKey);
    if (existing) return existing;
    if (!Number.isInteger(ttlMs) || ttlMs < 1000) throw new RangeError('ttlMs must be at least 1000 milliseconds.');
    const now = this.clock();
    const command = {
      schemaVersion: 1, commandId: randomUUID(), idempotencyKey, commandType, connectorId, accountId,
      target: { connectorId, accountId }, mode: this.mode,
      decisionId: input.decisionId, positionIntentId: input.positionIntentId,
      decisionVersion: input.decisionVersion ?? null, symbol: String(input.symbol || '').toUpperCase(), direction: String(input.direction || '').toUpperCase(),
      volume: input.volume, orderType: input.orderType ?? null, price: input.price ?? null,
      stopLoss: input.stopLoss ?? null, takeProfit: input.takeProfit ?? null, positionId: input.positionId ?? null,
      createdAt: new Date(now).toISOString(), issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + ttlMs).toISOString(),
      correlationId: input.correlationId || randomUUID(), riskApproval: input.riskApproval,
      policyVersion: input.riskApproval.policyVersion, auditReason: input.auditReason,
      status: 'READY', readyAt: new Date(now).toISOString(), attemptCount: 0, claim: null, acknowledgement: null, brokerResult: null,
      stateHistory: [{ state: 'CREATED', at: new Date(now).toISOString(), reason: 'RISK_APPROVED_COMMAND_CREATED' }, { state: 'READY', at: new Date(now).toISOString(), reason: 'RISK_APPROVED_COMMAND_READY' }]
    };
    const check = validateCommand(command, { now, expectedConnectorId: connectorId, expectedMode: this.mode, expectedAccountId: accountId });
    if (!check.valid) throw new Error(`Invalid trade command: ${check.errors.join(' ')}`);
    const result = await this.repository.saveCommandIfAbsent(connectorId, command.commandId, command, idempotencyKey);
    if (result?.existing) return result.existing;
    return command;
  }
}
export default CommandManager;

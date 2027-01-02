// ===============================================
// File: src/database/decisions.repository.js
// Purpose: Persist validated, idempotent decision records and lifecycle transitions.
// ===============================================
import { databaseService } from './database.service.js';
import { paths } from './database.schema.js';
import { DECISION_STATUS, DECISION_DIRECTIONS, DECISION_LIFECYCLE_STATES, canTransitionDecision } from '../constants/decisions.js';

const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
const validPlan = plan => Boolean(plan && ['entryPrice', 'stopLoss', 'takeProfit'].every(key => Number.isFinite(Number(plan[key])) && Number(plan[key]) > 0));
const validDate = value => Number.isFinite(Date.parse(value));
const safeSymbol = value => String(value || '').trim().toUpperCase();
const stableIdentity = record => JSON.stringify({
  symbol: record.symbol, decisionId: record.decisionId, direction: record.direction,
  status: record.status, timeframe: record.timeframe ?? null,
  timeframes: record.timeframes ?? null, tradePlan: record.tradePlan ?? null,
  executionMode: record.executionMode, configVersion: record.configVersion ?? null
});

function createDecisionRecord(symbol, id, decision) {
  const normalizedSymbol = safeSymbol(symbol);
  const decisionId = String(id || '').trim();
  if (!normalizedSymbol || !/^[A-Z0-9._-]{1,32}$/.test(normalizedSymbol) || !decisionId || /[.#$\[\]/]/.test(decisionId) || decisionId.length > 128 || !decision || typeof decision !== 'object' || Array.isArray(decision)) {
    const error = new Error('A valid symbol, decision ID and decision object are required.');
    error.code = 'INVALID_DECISION_IDENTITY';
    throw error;
  }
  const status = String(decision.status || '').toUpperCase();
  const direction = String(decision.direction || '').toUpperCase();
  if (!DECISION_LIFECYCLE_STATES.includes(status)) throw Object.assign(new Error('Decision lifecycle status is invalid.'), { code: 'INVALID_DECISION_STATUS' });
  if (!DECISION_DIRECTIONS.includes(direction)) throw Object.assign(new Error('Decision direction is invalid.'), { code: 'INVALID_DECISION_DIRECTION' });
  const mode = String(decision.executionMode || decision.mode || 'PAPER').toUpperCase();
  if (!MODES.has(mode)) throw Object.assign(new Error('Decision execution mode is invalid.'), { code: 'INVALID_DECISION_MODE' });
  if (!validDate(decision.createdAt || decision.recordedAt)) throw Object.assign(new Error('Decision createdAt timestamp is required.'), { code: 'DECISION_TIMESTAMP_REQUIRED' });
  if (decision.expiresAt && !validDate(decision.expiresAt)) throw Object.assign(new Error('Decision expiresAt timestamp is invalid.'), { code: 'INVALID_DECISION_EXPIRY' });
  if (decision.expiresAt && Date.parse(decision.expiresAt) <= Date.parse(decision.createdAt || decision.recordedAt)) throw Object.assign(new Error('Decision expiry must follow creation.'), { code: 'INVALID_DECISION_EXPIRY' });

  if (status === DECISION_STATUS.CANDIDATE) {
    if (!['BUY', 'SELL'].includes(direction) || !validPlan(decision.tradePlan) || !decision.confidence || !decision.configVersion) {
      throw Object.assign(new Error('Candidate requires BUY/SELL direction, complete trade plan, confidence and configuration metadata.'), { code: 'INCOMPLETE_CANDIDATE' });
    }
    if (!Number.isFinite(Number(decision.confidence.overall)) || Number(decision.confidence.overall) < 0 || Number(decision.confidence.overall) > 100) {
      throw Object.assign(new Error('Candidate confidence must be between 0 and 100.'), { code: 'INVALID_CANDIDATE_CONFIDENCE' });
    }
    if (!decision.timeframeAgreement || !decision.timeframes?.M5?.candleId || !decision.timeframes?.M15?.candleId) {
      throw Object.assign(new Error('Candidate requires confirmed M5/M15 timeframe evidence.'), { code: 'TIMEFRAME_CONFIRMATION_REQUIRED' });
    }
    const entry = Number(decision.tradePlan.entryPrice), stop = Number(decision.tradePlan.stopLoss), target = Number(decision.tradePlan.takeProfit);
    const risk = Math.abs(entry - stop), reward = Math.abs(target - entry);
    if (risk <= 0 || reward / risk < 1.5 || (direction === 'BUY' && !(stop < entry && target > entry)) || (direction === 'SELL' && !(stop > entry && target < entry))) {
      throw Object.assign(new Error('Candidate trade plan is inconsistent or below the 1.5:1 reward-to-risk minimum.'), { code: 'INVALID_CANDIDATE_TRADE_PLAN' });
    }
    if (!decision.expiresAt || Date.parse(decision.expiresAt) <= Date.now()) throw Object.assign(new Error('Candidate must have a future expiry timestamp.'), { code: 'DECISION_EXPIRED' });
  }
  if (status === DECISION_STATUS.HOLD && direction !== 'HOLD') throw Object.assign(new Error('HOLD status must use HOLD direction.'), { code: 'DECISION_DIRECTION_STATUS_MISMATCH' });
  if (status === DECISION_STATUS.NO_CANDIDATE && direction !== 'NONE') throw Object.assign(new Error('NO_CANDIDATE status must use NONE direction.'), { code: 'DECISION_DIRECTION_STATUS_MISMATCH' });
  if (status === DECISION_STATUS.REJECTED && !Array.isArray(decision.rejectionReasons)) throw Object.assign(new Error('Rejected decisions require rejection reasons.'), { code: 'REJECTION_REASON_REQUIRED' });

  return {
    ...decision,
    schemaVersion: 3,
    symbol: normalizedSymbol,
    decisionId,
    direction,
    status,
    executionMode: mode,
    mode,
    active: status === DECISION_STATUS.CANDIDATE && decision.active !== false,
    createdAt: decision.createdAt || decision.recordedAt,
    recordedAt: decision.recordedAt || decision.createdAt,
    updatedAt: decision.updatedAt || new Date().toISOString()
  };
}

async function saveIdempotently(record) {
  const path = paths.decisions(record.symbol);
  const result = await databaseService.transaction(path, current => {
    const all = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    const prior = all[record.decisionId];
    if (prior) return all;
    if (record.status === DECISION_STATUS.CANDIDATE) {
      const active = Object.values(all).find(item => item?.active === true && item.status === DECISION_STATUS.CANDIDATE && item.executionMode === record.executionMode && !(Date.parse(item.expiresAt) <= Date.now()));
      if (active) return undefined;
    }
    return { ...all, [record.decisionId]: record };
  });
  const saved = result?.value?.[record.decisionId];
  if (saved) {
    if (stableIdentity(saved) !== stableIdentity(record)) {
      throw Object.assign(new Error('Decision ID already exists with a different decision payload.'), { code: 'DECISION_IDEMPOTENCY_CONFLICT' });
    }
    return saved;
  }
  const active = Object.values(result?.value || {}).find(item => item?.active === true && item.status === DECISION_STATUS.CANDIDATE && item.executionMode === record.executionMode) || null;
  if (active) throw Object.assign(new Error('An active candidate already exists for this symbol and mode.'), { code: 'ACTIVE_CANDIDATE_EXISTS', existingCandidate: active });
  throw Object.assign(new Error('Decision transaction did not commit.'), { code: 'DECISION_WRITE_NOT_COMMITTED' });
}

export const decisionsRepository = Object.freeze({
  async saveDecision(first, second, third) {
    const input = first && typeof first === 'object' && second === undefined
      ? createDecisionRecord(first.symbol, first.decisionId, first)
      : createDecisionRecord(first, second, third);
    const prior = await databaseService.get(paths.decision(input.symbol, input.decisionId));
    if (prior) {
      if (stableIdentity(prior) !== stableIdentity(input)) throw Object.assign(new Error('Decision ID already exists with a different decision payload.'), { code: 'DECISION_IDEMPOTENCY_CONFLICT' });
      return prior;
    }
    return saveIdempotently(input);
  },

  getDecision(symbol, id) {
    return databaseService.get(paths.decision(safeSymbol(symbol), id));
  },

  async listDecisions(symbol, limit = 100, { mode } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('Decision limit must be between 1 and 5000.');
    const normalizedMode = mode ? String(mode).toUpperCase() : null;
    if (normalizedMode && !MODES.has(normalizedMode)) throw new Error('Invalid decision mode filter.');
    const value = await databaseService.get(paths.decisions(safeSymbol(symbol)));
    return Object.values(value || {})
      .filter(item => item && typeof item === 'object' && (!normalizedMode || item.executionMode === normalizedMode || (!item.executionMode && normalizedMode === 'PAPER')))
      .sort((a, b) => String(b.recordedAt || b.createdAt || '').localeCompare(String(a.recordedAt || a.createdAt || '')))
      .slice(0, limit);
  },

  async getActiveCandidate(symbol, mode) {
    return (await this.listDecisions(symbol, 5000, { mode })).find(item => item.status === DECISION_STATUS.CANDIDATE && item.active === true && (!item.expiresAt || Date.parse(item.expiresAt) > Date.now())) || null;
  },

  async reserveActiveCandidate(symbol, id, decision) {
    return saveIdempotently(createDecisionRecord(symbol, id, { ...decision, status: DECISION_STATUS.CANDIDATE }));
  },

  async transitionDecision(symbol, id, nextStatus, { reason = null, metadata = {} } = {}) {
    const normalizedSymbol = safeSymbol(symbol);
    if (!DECISION_LIFECYCLE_STATES.includes(nextStatus)) throw new Error('Unknown decision lifecycle state.');
    const result = await databaseService.transaction(paths.decisions(normalizedSymbol), current => {
      const all = current && typeof current === 'object' ? current : {};
      const prior = all[id];
      if (!prior) return all;
      if (prior.status === nextStatus) return all;
      if (!canTransitionDecision(prior.status, nextStatus)) return all;
      const now = new Date().toISOString();
      return { ...all, [id]: {
        ...prior, ...metadata, status: nextStatus,
        active: nextStatus === DECISION_STATUS.CANDIDATE && prior.active === true,
        rejectionReasons: reason ? [...new Set([...(prior.rejectionReasons || []), String(reason)])] : prior.rejectionReasons || [],
        updatedAt: now,
        ...(nextStatus === DECISION_STATUS.REJECTED ? { rejectedAt: now } : {}),
        ...(nextStatus === DECISION_STATUS.EXPIRED ? { expiredAt: now } : {}),
        ...(nextStatus === DECISION_STATUS.CANCELED ? { canceledAt: now } : {})
      } };
    });
    const updated = result?.value?.[id];
    if (!updated) return { updated: false, reason: 'DECISION_NOT_FOUND' };
    if (updated.status !== nextStatus) return { updated: false, reason: 'INVALID_LIFECYCLE_TRANSITION', currentStatus: updated.status };
    return { updated: true, decision: updated };
  },

  async releaseActiveCandidate(symbol, id) {
    const result = await this.transitionDecision(symbol, id, DECISION_STATUS.CANCELED, { reason: 'ACTIVE_CANDIDATE_RELEASED' });
    return result.updated;
  },

  async listPendingDecisions({ symbols, connectorId, limit = 50, mode = 'PAPER' } = {}) {
    if (!Array.isArray(symbols) || !symbols.length || !connectorId) throw new Error('Connector ID and supported symbols are required.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Pending decision limit must be between 1 and 100.');
    const normalizedMode = String(mode).toUpperCase();
    if (!MODES.has(normalizedMode)) throw new Error('Invalid pending decision mode.');
    const key = Buffer.from(String(connectorId)).toString('base64url');
    const now = Date.now();
    const pending = [];
    for (const rawSymbol of symbols) {
      const symbol = safeSymbol(rawSymbol);
      for (const row of await this.listDecisions(symbol, 5000, { mode: normalizedMode })) {
        if (row.status !== DECISION_STATUS.CANDIDATE || row.active !== true || !['BUY', 'SELL'].includes(row.direction) || !validPlan(row.tradePlan)) continue;
        if (!row.expiresAt || Date.parse(row.expiresAt) <= now) continue;
        const ack = await databaseService.get(`decision_delivery_acks/${key}/${symbol}/${row.decisionId}`);
        if (ack && ['RECEIVED', 'REJECTED'].includes(ack.status)) continue;
        pending.push(row);
      }
    }
    return pending.sort((a, b) => String(a.recordedAt || '').localeCompare(String(b.recordedAt || ''))).slice(0, limit);
  },

  async acknowledgeDecision({ connectorId, symbol, decisionId, status }) {
    if (!connectorId || !symbol || !decisionId || !['RECEIVED', 'REJECTED'].includes(status)) throw new Error('Invalid decision acknowledgement.');
    const normalizedSymbol = safeSymbol(symbol);
    const key = Buffer.from(String(connectorId)).toString('base64url');
    const decision = await databaseService.get(paths.decision(normalizedSymbol, decisionId));
    if (!decision) return { acknowledged: false, reason: 'DECISION_NOT_FOUND' };
    if (decision.status !== DECISION_STATUS.CANDIDATE || decision.executionMode !== 'PAPER' || !decision.expiresAt || Date.parse(decision.expiresAt) <= Date.now()) {
      return { acknowledged: false, reason: 'DECISION_NOT_ELIGIBLE' };
    }
    const ack = { connectorId, symbol: normalizedSymbol, decisionId, status, acknowledgedAt: new Date().toISOString(), schemaVersion: 2 };
    await databaseService.set(`decision_delivery_acks/${key}/${normalizedSymbol}/${decisionId}`, ack);
    return { acknowledged: true, ack };
  },

  async rejectDecision(symbol, id, reason) {
    const result = await this.transitionDecision(symbol, id, DECISION_STATUS.REJECTED, { reason: reason || 'REJECTED' });
    return result.updated;
  }
});

export default decisionsRepository;

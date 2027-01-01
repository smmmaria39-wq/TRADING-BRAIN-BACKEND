// ===============================================
// File: src/api/controllers/decisions.controller.js
// Purpose: Expose authenticated, sanitized decision inspection and acknowledgements.
// ===============================================
import { randomUUID } from 'node:crypto';
import { getServices } from '../middleware/authentication.js';

const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);
const connectorIdentity = req => {
  const id = req.auth?.id;
  if (req.auth?.type !== 'connector' || typeof id !== 'string' || !id.trim()) {
    throw Object.assign(new Error('Authenticated connector identity is required.'), { status: 401, code: 'CONNECTOR_UNAUTHORIZED' });
  }
  return id;
};
const requestContext = req => ({ params: req.params, query: req.query, identity: req.auth ?? null, requestId: req.id ?? req.headers['x-request-id'] ?? randomUUID() });
const publicDecision = decision => {
  if (!decision || typeof decision !== 'object') return decision;
  const allowed = [
    'schemaVersion', 'decisionId', 'symbol', 'timeframe', 'candleId', 'direction',
    'status', 'outcome', 'active', 'timeframeAgreement', 'timeframes', 'tradePlan',
    'confidence', 'strategyEvidence', 'configVersion', 'executionMode', 'mode',
    'sourceTimestamp', 'createdAt', 'recordedAt', 'updatedAt', 'expiresAt',
    'rejectionReasons', 'rejectionDetails', 'expiredAt', 'rejectedAt', 'canceledAt'
  ];
  return Object.fromEntries(allowed.filter(key => decision[key] !== undefined).map(key => [key, decision[key]]));
};
const validateMode = value => {
  const mode = String(value || 'PAPER').toUpperCase();
  if (!MODES.has(mode)) throw Object.assign(new Error('mode must be PAPER, DEMO or LIVE.'), { status: 400, code: 'INVALID_MODE' });
  return mode;
};
const validateLimit = (value, maximum) => {
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > maximum) throw Object.assign(new Error(`limit must be an integer from 1 to ${maximum}.`), { status: 400, code: 'INVALID_LIMIT' });
  return limit;
};

export async function listDecisions(req, res) {
  const service = getServices(req).decisions;
  if (typeof service?.listDecisions !== 'function') throw Object.assign(new Error('decisions.listDecisions is not configured.'), { status: 503, code: 'SERVICE_OPERATION_UNAVAILABLE' });
  const limit = validateLimit(req.query.limit ?? 100, 500);
  const mode = validateMode(req.query.mode);
  const symbol = req.query.symbol ? String(req.query.symbol).toUpperCase() : undefined;
  if (symbol && !/^[A-Z0-9._-]{1,32}$/.test(symbol)) throw Object.assign(new Error('symbol is invalid.'), { status: 400, code: 'INVALID_SYMBOL' });
  const result = await service.listDecisions({ ...requestContext(req), query: { ...req.query, symbol, limit, mode } });
  const rows = (Array.isArray(result) ? result : []).filter(item => item.executionMode === mode || (!item.executionMode && mode === 'PAPER')).map(publicDecision);
  return res.status(200).json({ success: true, schemaVersion: 3, data: rows, count: rows.length, mode });
}

export async function getPendingDecisions(req, res) {
  const connectorId = connectorIdentity(req);
  const service = getServices(req).decisions;
  if (typeof service?.getPendingDecisions !== 'function') throw Object.assign(new Error('Connector decision delivery is not configured.'), { status: 503, code: 'DECISION_DELIVERY_UNAVAILABLE' });
  const mode = validateMode(req.query.mode);
  if (mode !== 'PAPER') throw Object.assign(new Error('Connector decision delivery is restricted to PAPER simulation.'), { status: 403, code: 'SIMULATION_ONLY' });
  const symbol = req.query.symbol ? String(req.query.symbol).toUpperCase() : null;
  if (symbol && !/^[A-Z0-9._-]{1,32}$/.test(symbol)) throw Object.assign(new Error('symbol is invalid.'), { status: 400, code: 'INVALID_SYMBOL' });
  const limit = validateLimit(req.query.limit ?? 50, 100);
  const result = await service.getPendingDecisions({ connectorId, symbol, limit, mode });
  const rows = (Array.isArray(result) ? result : []).map(publicDecision);
  return res.status(200).json({ success: true, schemaVersion: 3, data: { decisions: rows }, count: rows.length, mode });
}

export async function acknowledgeDecision(req, res) {
  const connectorId = connectorIdentity(req);
  const service = getServices(req).decisions;
  if (typeof service?.acknowledgeDecision !== 'function') throw Object.assign(new Error('Decision acknowledgement is not configured.'), { status: 503, code: 'DECISION_ACK_UNAVAILABLE' });
  const { symbol, decisionId, status = 'RECEIVED', mode = 'PAPER' } = req.body || {};
  if (String(mode).toUpperCase() !== 'PAPER') throw Object.assign(new Error('Decision acknowledgements are restricted to PAPER simulation.'), { status: 403, code: 'SIMULATION_ONLY' });
  if (typeof symbol !== 'string' || !/^[A-Za-z0-9._-]{1,32}$/.test(symbol) || typeof decisionId !== 'string' || !decisionId.trim() || decisionId.length > 128) {
    throw Object.assign(new Error('A valid symbol and decisionId are required.'), { status: 400, code: 'INVALID_ACKNOWLEDGEMENT' });
  }
  const normalizedStatus = String(status).toUpperCase();
  if (!['RECEIVED', 'REJECTED'].includes(normalizedStatus)) throw Object.assign(new Error('status must be RECEIVED or REJECTED.'), { status: 400, code: 'INVALID_ACKNOWLEDGEMENT_STATUS' });
  const result = await service.acknowledgeDecision({ connectorId, symbol: symbol.toUpperCase(), decisionId, status: normalizedStatus, mode: 'PAPER' });
  return res.status(result.acknowledged ? 200 : 409).json({ success: Boolean(result.acknowledged), schemaVersion: 3, data: result, mode: 'PAPER' });
}

export default { listDecisions, getPendingDecisions, acknowledgeDecision };

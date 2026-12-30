// ===============================================
// File: src/api/controllers/decisions.controller.js
// Purpose: Dashboard decision history and authenticated connector delivery.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

function connectorIdentity(req) {
  const connectorId = req.auth?.id;
  if (req.auth?.type !== 'connector' || typeof connectorId !== 'string' || !connectorId.trim()) {
    throw Object.assign(new Error('Authenticated connector identity is required.'), { status: 401, code: 'CONNECTOR_UNAUTHORIZED' });
  }
  return connectorId;
}

export async function listDecisions(req, res) {
  const service = getServices(req).decisions;
  if (typeof service?.listDecisions !== 'function') throw Object.assign(new Error('decisions.listDecisions service operation is not configured.'), { status: 503, code: 'SERVICE_OPERATION_UNAVAILABLE' });
  const limit = Number(req.query.limit ?? 100);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw Object.assign(new Error('limit must be between 1 and 500.'), { status: 400, code: 'INVALID_LIMIT' });
  const data = await service.listDecisions({ params: req.params, query: { ...req.query, limit }, identity: req.auth ?? null, requestId: req.id ?? req.headers['x-request-id'] ?? randomUUID() });
  return res.status(200).json({ success: true, data: Array.isArray(data) ? data : [], count: Array.isArray(data) ? data.length : 0 });
}

export async function getPendingDecisions(req, res) {
  const connectorId = connectorIdentity(req);
  const service = getServices(req).decisions;
  if (typeof service?.getPendingDecisions !== 'function') throw Object.assign(new Error('Connector decision delivery is not configured.'), { status: 503, code: 'DECISION_DELIVERY_UNAVAILABLE' });
  const symbol = req.query.symbol ? String(req.query.symbol).toUpperCase() : null;
  const limit = Number(req.query.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw Object.assign(new Error('limit must be between 1 and 100.'), { status: 400, code: 'INVALID_LIMIT' });
  const data = await service.getPendingDecisions({ connectorId, symbol, limit });
  return res.status(200).json({ success: true, schemaVersion: 1, data: { decisions: Array.isArray(data) ? data : [] }, count: Array.isArray(data) ? data.length : 0, mode: 'PAPER' });
}

export async function acknowledgeDecision(req, res) {
  const connectorId = connectorIdentity(req);
  const service = getServices(req).decisions;
  if (typeof service?.acknowledgeDecision !== 'function') throw Object.assign(new Error('Decision acknowledgement is not configured.'), { status: 503, code: 'DECISION_ACK_UNAVAILABLE' });
  const { symbol, decisionId, status = 'RECEIVED' } = req.body || {};
  if (typeof symbol !== 'string' || typeof decisionId !== 'string' || !decisionId.trim()) throw Object.assign(new Error('symbol and decisionId are required.'), { status: 400, code: 'INVALID_ACKNOWLEDGEMENT' });
  if (!['RECEIVED', 'REJECTED'].includes(status)) throw Object.assign(new Error('status must be RECEIVED or REJECTED.'), { status: 400, code: 'INVALID_ACKNOWLEDGEMENT_STATUS' });
  const data = await service.acknowledgeDecision({ connectorId, symbol: symbol.toUpperCase(), decisionId, status });
  return res.status(data.acknowledged ? 200 : 404).json({ success: data.acknowledged, schemaVersion: 1, data, mode: 'PAPER' });
}

export default { listDecisions, getPendingDecisions, acknowledgeDecision };

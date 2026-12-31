// ===============================================
// File: src/api/middleware/connector-auth.js
// Purpose: Authenticate connector identity and reject replayed/stale requests.
// ===============================================
import { timingSafeEqual } from 'node:crypto';
import { environment } from '../../config/environment.js';
import { databaseService } from '../../database/database.service.js';

function equal(a, b) {
  const supplied = Buffer.from(String(a ?? ''), 'utf8');
  const expected = Buffer.from(String(b ?? ''), 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
function safeId(value, max = 128) { return typeof value === 'string' && value.length > 0 && value.length <= max && /^[A-Za-z0-9_-]+$/.test(value); }

export default async function connectorAuth(req, res, next) {
  try {
    const expected = String(environment.connectorApiSecret ?? '').trim();
    const supplied = String(req.get('X-Connector-Secret') ?? '');
    const connectorId = String(req.get('X-Connector-ID') ?? '').trim();
    if (!expected || !supplied || !equal(supplied, expected)) return res.status(401).json({ success: false, error: { code: 'CONNECTOR_UNAUTHORIZED', message: 'Connector authentication failed.' } });
    if (!safeId(connectorId)) return res.status(400).json({ success: false, error: { code: 'CONNECTOR_ID_REQUIRED', message: 'A valid connector ID is required.' } });

    const timestampHeader = String(req.get('X-Connector-Timestamp') ?? '').trim();
    const nonce = String(req.get('X-Connector-Nonce') ?? '').trim();
    const timestamp = /^\d{13}$/.test(timestampHeader) ? Number(timestampHeader) : Date.parse(timestampHeader);
    const now = Date.now();
    if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > 30000) return res.status(401).json({ success: false, error: { code: 'CONNECTOR_REQUEST_STALE', message: 'A fresh connector timestamp is required.' } });
    if (!safeId(nonce, 128) || nonce.length < 16) return res.status(401).json({ success: false, error: { code: 'CONNECTOR_NONCE_REQUIRED', message: 'A unique connector request nonce is required.' } });

    // Durable single-use nonce prevents replay across backend restarts/instances.
    const nonceResult = await databaseService.setIfAbsent(`connector_nonces/${connectorId}/${nonce}`, { acceptedAt: new Date(now).toISOString(), timestamp });
    if (!nonceResult.created) return res.status(409).json({ success: false, error: { code: 'CONNECTOR_REPLAY_REJECTED', message: 'Connector request nonce has already been used.' } });

    req.auth = { type: 'connector', id: connectorId, authenticatedAt: new Date(now).toISOString(), nonce };
    return next();
  } catch (error) {
    // Do not log secrets, request headers, nonce values, or query strings.
    console.error('[TRADING_BRAIN][CONNECTOR_AUTH] Authentication middleware failed:', error?.code || 'AUTH_ERROR');
    return res.status(503).json({ success: false, error: { code: 'CONNECTOR_AUTH_UNAVAILABLE', message: 'Connector authentication could not be completed safely.' } });
  }
}

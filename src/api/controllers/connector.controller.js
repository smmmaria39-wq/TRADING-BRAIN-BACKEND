
// ===============================================
// File: src/api/controllers/connector.controller.js
// Purpose: Adapt authenticated connector API requests
//          to the connector service's documented interfaces.
// ===============================================

import { getServices } from '../middleware/authentication.js';

function getAuthenticatedConnector(req) {
  const connectorId = req.auth?.id;

  if (
    req.auth?.type !== 'connector' ||
    typeof connectorId !== 'string' ||
    !connectorId.trim()
  ) {
    throw Object.assign(
      new Error('Authenticated connector identity is required.'),
      {
        status: 401,
        code: 'CONNECTOR_UNAUTHORIZED'
      }
    );
  }

  return connectorId;
}

function getConnectorService(req) {
  const service = getServices(req).connector;

  if (!service) {
    throw Object.assign(
      new Error('Connector service is not configured.'),
      {
        status: 503,
        code: 'CONNECTOR_SERVICE_UNAVAILABLE'
      }
    );
  }

  return service;
}

function respond(res, data) {
  return res.status(200).json({
    success: true,
    data
  });
}

/**
 * POST /api/v1/connector/register
 */
export async function register(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);

  if (typeof service.register !== 'function') {
    throw new Error('Connector registration operation is unavailable.');
  }

  const data = await service.register({
    connectorId,
    version: req.body.version,
    terminalStatus: req.body.terminalStatus || 'UNKNOWN'
  });

  return respond(res, data);
}

/**
 * POST /api/v1/connector/heartbeat
 */
export async function heartbeat(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);

  if (typeof service.heartbeat !== 'function') {
    throw new Error('Connector heartbeat operation is unavailable.');
  }

  const data = await service.heartbeat({
    connectorId,
    version: req.body.version,
    terminalStatus: req.body.terminalStatus || 'UNKNOWN'
  });

  return respond(res, data);
}

/**
 * POST /api/v1/market/candles
 */
export async function ingestCandles(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);

  if (typeof service.ingestCandles !== 'function') {
    throw new Error('Candle ingestion operation is unavailable.');
  }

  if (
    req.body.connectorId &&
    req.body.connectorId !== connectorId
  ) {
    throw Object.assign(
      new Error('Payload connector ID does not match authenticated identity.'),
      {
        status: 403,
        code: 'CONNECTOR_ID_MISMATCH'
      }
    );
  }

  if (req.body.schemaVersion !== 1) {
    throw Object.assign(
      new Error('Unsupported candle payload schema version.'),
      {
        status: 400,
        code: 'UNSUPPORTED_SCHEMA_VERSION'
      }
    );
  }

  const data = await service.ingestCandles({
    connectorId,
    symbol: req.body.symbol,
    timeframe: req.body.timeframe,
    candles: req.body.candles
  });

  return respond(res, data);
}

export default {
  register,
  heartbeat,
  ingestCandles
};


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


/** POST /api/v1/connector/account/snapshot */
export async function accountSnapshot(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);
  if (req.body.connectorId && req.body.connectorId !== connectorId) throw Object.assign(new Error('Payload connector ID does not match authenticated identity.'), { status: 403, code: 'CONNECTOR_ID_MISMATCH' });
  const data = await service.ingestAccountSnapshot({ connectorId, schemaVersion: req.body.schemaVersion, account: req.body.account, positions: req.body.positions || [], pendingOrders: req.body.pendingOrders || [], recentDeals: req.body.recentDeals || [] });
  return respond(res, data);
}

/** POST /api/v1/connector/commands/claim */
export async function claimCommand(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);
  const data = await service.claimCommand({ connectorId, accountId: req.body.accountId, mode: req.body.mode });
  return respond(res, { command: data, claimed: Boolean(data) });
}

/** POST /api/v1/connector/commands/:commandId/acknowledgement */
export async function acknowledgeCommand(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);
  const data = await service.recordCommandAcknowledgement({ connectorId, commandId: req.params.commandId, accountId: req.body.accountId, mode: req.body.mode, acknowledgement: { preflightAccepted: req.body.preflightAccepted, reason: req.body.reason } });
  return respond(res, data);
}

/** POST /api/v1/connector/commands/:commandId/result */
export async function executionResult(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);
  const data = await service.recordExecutionResult({ connectorId, commandId: req.params.commandId, accountId: req.body.accountId, mode: req.body.mode, resultStatus: req.body.resultStatus, result: req.body.result, brokerResult: req.body.brokerResult });
  return respond(res, data);
}

/** POST /api/v1/connector/symbols/metadata */
export async function symbolMetadata(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);
  const data = await service.ingestSymbolMetadata({ connectorId, accountId: req.body.accountId, symbol: req.body.symbol, metadata: req.body.metadata || {} });
  return respond(res, data);
}

/** POST /api/v1/connector/reconciliation */
export async function reconciliationSnapshot(req, res) {
  const connectorId = getAuthenticatedConnector(req);
  const service = getConnectorService(req);
  const data = await service.getReconciliationSnapshot({ connectorId, accountId: req.body.accountId });
  return respond(res, data);
}

export default {
  register, heartbeat, ingestCandles, accountSnapshot, symbolMetadata, claimCommand, acknowledgeCommand, executionResult, reconciliationSnapshot
};


// ===============================================
// File: src/services/connector.service.js
// Purpose: Register MT5 connectors, record heartbeats
//          ingest candles, bind broker accounts and manage safe commands.
// ===============================================
import { databaseService } from '../database/database.service.js';
import { environment, isExecutionEnabled } from '../config/environment.js';
import { DB_PATHS, paths, selectBrokerReconciliationCommands } from '../database/database.schema.js';

const TIMEFRAME_DURATION_MS = Object.freeze({
  M5: 5 * 60 * 1000,
  M15: 15 * 60 * 1000
});

function requiredString(value, field, maxLength = 128) {
  const result = String(value ?? '').trim();

  if (!result || result.length > maxLength) {
    throw new Error(`Invalid ${field}.`);
  }

  return result;
}

function parseTimestamp(value, field) {
  const timestamp =
    typeof value === 'number'
      ? value
      : Date.parse(value);

  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    throw new Error(`Invalid ${field}.`);
  }

  return timestamp;
}

function normalizeCandle(candle, index, timeframe, now) {
  if (!candle || typeof candle !== 'object' || Array.isArray(candle)) {
    throw new Error(`Invalid candle at index ${index}.`);
  }

  const openTime = parseTimestamp(
    candle.openTime ?? candle.timestamp ?? candle.time,
    `openTime at candle index ${index}`
  );

  const closeTime = parseTimestamp(
    candle.closeTime,
    `closeTime at candle index ${index}`
  );

  const expectedDuration = TIMEFRAME_DURATION_MS[timeframe];

  if (closeTime - openTime !== expectedDuration) {
    throw new Error(
      `Candle duration does not match ${timeframe} at index ${index}.`
    );
  }

  // Reject forming or future candles.
  if (closeTime > now) {
    throw new Error(
      `Candle at index ${index} is not completed.`
    );
  }

  const open = Number(candle.open);
  const high = Number(candle.high);
  const low = Number(candle.low);
  const close = Number(candle.close);
  const tickVolume = Number(candle.tickVolume);

  if (
    ![open, high, low, close, tickVolume].every(Number.isFinite) ||
    open <= 0 ||
    high <= 0 ||
    low <= 0 ||
    close <= 0 ||
    tickVolume < 0
  ) {
    throw new Error(
      `Invalid numeric candle values at index ${index}.`
    );
  }

  if (
    high < Math.max(open, close) ||
    low > Math.min(open, close) ||
    high < low
  ) {
    throw new Error(
      `Invalid OHLC relationship at candle index ${index}.`
    );
  }

  const candleId = requiredString(
    candle.candleId ?? String(openTime),
    `candleId at index ${index}`,
    200
  );

  return {
    candleId,
    openTime: new Date(openTime).toISOString(),
    closeTime: new Date(closeTime).toISOString(),
    timestamp: openTime,
    open,
    high,
    low,
    close,
    tickVolume,
    completed: true,
    source: 'MT5',
    receivedAt: new Date(now).toISOString()
  };
}

export class ConnectorService {
  constructor({
    connectorRepository,
    marketDataRepository,
    heartbeatService,
    supportedInstruments,
    supportedTimeframes,
    analysisService = null,
    notificationService = null,
    mode = environment.defaultMode,
    database = databaseService
  } = {}) {
    if (
      !connectorRepository ||
      !marketDataRepository ||
      !heartbeatService
    ) {
      throw new TypeError(
        'Connector repository, market-data repository and heartbeat service are required.'
      );
    }

    if (!['PAPER', 'DEMO', 'LIVE'].includes(mode)) throw new Error('Unsupported connector runtime mode.');
    this.mode = mode;
    this.database = database;
    this.connectors = connectorRepository;
    this.market = marketDataRepository;

    // Keep the service reference separate from the heartbeat() method.
    this.heartbeatService = heartbeatService;
    this.analysisService = analysisService;
    this.notifications = notificationService;

    this.symbols = new Set(
      (supportedInstruments || []).map(value =>
        String(value).toUpperCase()
      )
    );

    this.timeframes = new Set(
      (supportedTimeframes || []).map(value =>
        String(value).toUpperCase()
      )
    );

    if (!this.symbols.size || !this.timeframes.size) {
      throw new Error(
        'Supported instruments and timeframes must be explicitly configured.'
      );
    }

    for (const timeframe of this.timeframes) {
      if (!TIMEFRAME_DURATION_MS[timeframe]) {
        throw new Error(`Unsupported configured timeframe: ${timeframe}`);
      }
    }
  }

  /**
   * Register an authenticated connector.
   */
  async register({
    connectorId,
    version,
    terminalStatus = 'UNKNOWN'
  } = {}) {
    const id = requiredString(connectorId, 'connectorId');
    const connectorVersion = requiredString(version, 'version', 64);

    const allowedStatuses = new Set([
      'CONNECTED',
      'DISCONNECTED',
      'UNKNOWN',
      'RUNNING',
      'STOPPED'
    ]);

    const status = String(terminalStatus).toUpperCase();

    if (!allowedStatuses.has(status)) {
      throw new Error('Invalid terminal status.');
    }

    const existing = await this.connectors.getConnector(id);

    const now = new Date().toISOString();

    const record = {
      connectorId: id,
      version: connectorVersion,
      terminalStatus: status,
      registeredAt: existing?.registeredAt || now,
      lastRegistrationAt: now,
      lastHeartbeatAt: existing?.lastHeartbeatAt || null,
      disabled: existing?.disabled === true,
      mode: this.mode,
      accountId: existing?.accountId || null,
      accountType: existing?.accountType || null
    };

    await this.connectors.saveConnector(id, record);

    if (!existing && this.notifications?.connectorRegistered) {
      await this.notifications.connectorRegistered(id).catch(error => {
        console.error('[TRADING_BRAIN] Connector notification failed:', error.message);
      });
    }

    return {
      registered: true,
      connectorId: id,
      version: connectorVersion,
      terminalStatus: status,
      mode: this.mode,
      accountId: existing?.accountId || null,
      accountType: existing?.accountType || null
    };
  }

  /**
   * Record an authenticated connector heartbeat.
   */
  async heartbeat({
    connectorId,
    version,
    terminalStatus = 'UNKNOWN'
  } = {}) {
    const id = requiredString(connectorId, 'connectorId');

    const connector = await this.connectors.getConnector(id);

    if (!connector) {
      throw new Error('Connector must be registered before heartbeat.');
    }

    if (connector.disabled === true) {
      throw new Error('Connector is disabled.');
    }

    return this.heartbeatServiceRecord(id, {
      version: version || connector.version,
      terminalStatus
    });
  }

  async heartbeatServiceRecord(connectorId, payload) {
    return this.heartbeatService.record(connectorId, payload);
  }

  /**
   * Accept normalized, completed candles from an authenticated connector.
   */
  async ingestCandles({
    connectorId,
    symbol,
    timeframe,
    candles
  } = {}) {
    const id = requiredString(connectorId, 'connectorId');

    const connector = await this.connectors.getConnector(id);

    if (!connector) {
      throw new Error(
        'Connector must be registered before candle ingestion.'
      );
    }

    if (connector.disabled === true) {
      throw new Error('Connector is disabled.');
    }

    const normalizedSymbol = String(symbol || '').toUpperCase();
    const normalizedTimeframe = String(timeframe || '').toUpperCase();

    if (!this.symbols.has(normalizedSymbol)) {
      throw new Error('Unsupported symbol.');
    }

    if (!this.timeframes.has(normalizedTimeframe)) {
      throw new Error('Unsupported timeframe.');
    }

    if (
      !Array.isArray(candles) ||
      candles.length === 0 ||
      candles.length > 500
    ) {
      throw new Error(
        'Candle batch must contain between 1 and 500 candles.'
      );
    }

    const now = Date.now();

    const normalized = candles.map((candle, index) =>
      normalizeCandle(candle, index, normalizedTimeframe, now)
    );

    for (let index = 1; index < normalized.length; index += 1) {
      if (
        Date.parse(normalized[index].openTime) <=
        Date.parse(normalized[index - 1].openTime)
      ) {
        throw new Error(
          'Candles must be strictly chronological without duplicate timestamps.'
        );
      }
    }

    const accepted = await this.market.saveCandles(
      normalizedSymbol,
      normalizedTimeframe,
      normalized
    );
    await this.connectors.updateConnector(id, { lastMarketDataAt: new Date(now).toISOString() });

    let analysisResult = null;
    let analysisError = null;
    if (normalizedTimeframe === 'M5' && this.analysisService?.processSymbol) {
      try {
        analysisResult = await this.analysisService.processSymbol(normalizedSymbol);
        if (normalizedTimeframe === 'M5' && analysisResult?.status === 'COMPLETED' && this.notifications?.analysisCompleted) {
          await this.notifications.analysisCompleted(normalizedSymbol, {
            decisionId: analysisResult.decisionId
          }).catch(notificationError => {
            console.error('[TRADING_BRAIN] Analysis notification failed:', notificationError.message);
          });
        }
      } catch (error) {
        analysisError = { message: error.message, code: error.code || 'ANALYSIS_PROCESSING_FAILED' };
        console.error(`[TRADING_BRAIN] Market analysis failed for ${normalizedSymbol}:`, error.message);
      }
    }

    return {
      connectorId: id,
      symbol: normalizedSymbol,
      timeframe: normalizedTimeframe,
      accepted,
      latestCandle: normalized.at(-1),
      analysis: analysisResult,
      analysisError,
      receivedAt: new Date(now).toISOString()
    };
  }

  /** Persist broker account snapshot and bind the connector to one account/mode. */
  async ingestAccountSnapshot({ connectorId, schemaVersion = 1, account = {}, positions = [], pendingOrders = [], recentDeals = [] } = {}) {
    const id = requiredString(connectorId, 'connectorId');
    if (schemaVersion !== 1) throw new Error('Unsupported account snapshot schemaVersion.');
    const connector = await this.connectors.getConnector(id);
    if (!connector || connector.disabled === true) throw new Error('Registered, enabled connector is required.');
    if (this.mode === 'PAPER') throw new Error('Broker account snapshots cannot be used to alter the isolated PAPER account.');
    const accountId = requiredString(account.accountId, 'account.accountId');
    const accountType = String(account.accountType || '').toUpperCase();
    const expectedType = this.mode === 'LIVE' ? 'REAL' : 'DEMO';
    if (accountType !== expectedType) throw new Error(`Broker account type does not match selected ${this.mode} mode.`);
    const currency = requiredString(account.currency, 'account.currency', 12).toUpperCase();
    for (const key of ['balance', 'equity', 'margin', 'freeMargin', 'leverage']) {
      if (!Number.isFinite(Number(account[key])) || Number(account[key]) < 0 || (key === 'leverage' && Number(account[key]) <= 0)) throw new Error(`Invalid broker account ${key}.`);
    }
    if (!Array.isArray(positions) || !Array.isArray(pendingOrders) || !Array.isArray(recentDeals)) throw new Error('Positions, pendingOrders and recentDeals must be arrays.');
    if (positions.length > 1000 || pendingOrders.length > 1000 || recentDeals.length > 2000) throw new Error('Broker snapshot exceeds the accepted item limit.');
    const validRecords = list => list.every(item => item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length <= 80 && !Object.keys(item).some(key => /password|private.?key|token|authorization|secret/i.test(key)));
    if (![validRecords(positions), validRecords(pendingOrders), validRecords(recentDeals)].every(Boolean)) throw new Error('Broker snapshot contains malformed records or prohibited credential fields.');
    const now = new Date().toISOString();
    const record = {
      schemaVersion: 1, connectorId: id, accountId, accountType, mode: this.mode, currency,
      balance: Number(account.balance), equity: Number(account.equity), margin: Number(account.margin), freeMargin: Number(account.freeMargin), leverage: Number(account.leverage),
      highWaterMarkEquity: Number(account.highWaterMarkEquity ?? account.equity), dailyStartingEquity: account.dailyStartingEquity == null ? null : Number(account.dailyStartingEquity),
      dailyRealizedPnl: account.dailyRealizedPnl == null ? null : Number(account.dailyRealizedPnl), dailyUnrealizedPnl: account.dailyUnrealizedPnl == null ? null : Number(account.dailyUnrealizedPnl),
      broker: { login: account.login == null ? null : String(account.login).slice(0, 64), server: account.server == null ? null : String(account.server).slice(0, 128), company: account.company == null ? null : String(account.company).slice(0, 128) },
      positions, pendingOrders, recentDeals, verified: true, receivedAt: now
    };
    if (![record.highWaterMarkEquity, ...(record.dailyStartingEquity === null ? [] : [record.dailyStartingEquity]), ...(record.dailyRealizedPnl === null ? [] : [record.dailyRealizedPnl]), ...(record.dailyUnrealizedPnl === null ? [] : [record.dailyUnrealizedPnl])].every(Number.isFinite)) throw new Error('Invalid equity high-water mark or daily P&L snapshot.');
    if (connector.accountId && connector.accountId !== accountId) throw new Error('Connector is already bound to a different broker account.');
    const previous = await this.database.get(`${DB_PATHS.legacyBrokerAccountRoot}/${id}`);
    if (previous?.accountId && previous.accountId !== accountId) throw new Error('Stored broker account binding mismatch.');
    // Materialize the latest broker truth into stable lifecycle paths. Validate
    // every broker key before the first write, so malformed snapshots cannot leave
    // a partially persisted account record. Positions/orders reflect current state;
    // deal history is retained.
    const keyed = (items, idKeys) => {
      const records = {};
      for (const item of items) {
        const key = idKeys.map(field => item[field]).find(value => value !== undefined && value !== null && String(value) !== '');
        if (key === undefined) throw new Error('Broker snapshot item is missing a stable ticket/id.');
        const normalized = String(key);
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(normalized)) throw new Error('Broker snapshot ticket/id is not a valid database key.');
        if (Object.hasOwn(records, normalized)) throw new Error('Broker snapshot contains duplicate ticket/id values.');
        records[normalized] = item;
      }
      return records;
    };
    const positionsById = keyed(positions, ['positionId', 'ticket', 'identifier', 'id']);
    const ordersById = keyed(pendingOrders, ['orderId', 'ticket', 'order', 'id']);
    const dealsById = keyed(recentDeals, ['dealId', 'ticket', 'deal', 'id']);
    const stampRecord = (item, key, field) => ({ ...item, schemaVersion: 1, connectorId: id, mode: this.mode, accountId, [field]: key, updatedAt: now });
    await this.database.set(paths.brokerPositions(this.mode, accountId), Object.fromEntries(Object.entries(positionsById).map(([key, item]) => [key, stampRecord(item, key, 'positionId')])));
    await this.database.set(paths.brokerOrders(this.mode, accountId), Object.fromEntries(Object.entries(ordersById).map(([key, item]) => [key, stampRecord(item, key, 'orderId')])));
    for (const [key, item] of Object.entries(dealsById)) {
      await this.database.set(`${paths.brokerDeals(this.mode, accountId)}/${key}`, stampRecord(item, key, 'dealId'));
    }
    // Publish the fresh account snapshot last so a failed lifecycle write cannot
    // advertise the snapshot as current to the execution gate.
    await this.database.set(`${DB_PATHS.legacyBrokerAccountRoot}/${id}`, record);
    await this.database.set(paths.brokerAccount(this.mode, accountId), record);
    await this.brokerExecution?.onAccountSnapshot(id, record);
    await this.connectors.updateConnector(id, { accountId, accountType, mode: this.mode, accountSnapshotAt: now, accountSnapshotFresh: true });
    return { accepted: true, connectorId: id, accountId, accountType, mode: this.mode, verified: true, receivedAt: now, positionCount: positions.length, pendingOrderCount: pendingOrders.length, recentDealCount: recentDeals.length };
  }

  async getBoundAccount(connectorId) {
    const id = requiredString(connectorId, 'connectorId');
    const connector = await this.connectors.getConnector(id);
    if (!connector || !connector.accountId) return null;
    const account = await this.database.get(paths.brokerAccount(this.mode, connector.accountId))
      || await this.database.get(`${DB_PATHS.legacyBrokerAccountRoot}/${id}`);
    if (!account || account.accountId !== connector.accountId || account.mode !== this.mode || account.verified !== true) return null;
    return account;
  }

  /** Queue a risk-approved virtual command. This path is PAPER-only. */
  async queueSimulationCommand(command = {}) {
    if (this.mode !== 'PAPER') throw new Error('Virtual simulation commands are PAPER-only.');
    const connectorId = requiredString(command.connectorId, 'connectorId');
    const connector = await this.connectors.getConnector(connectorId);
    if (!connector || connector.disabled === true) throw new Error('Registered, enabled connector is required.');
    if (command.accountId && command.accountId !== 'virtual') throw new Error('PAPER commands must target the virtual account.');
    const now = Date.now();
    const ttlMs = Number(command.ttlMs ?? 60000);
    if (!Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > 15 * 60 * 1000) throw new Error('Invalid simulation command TTL.');
    const { randomUUID } = await import('node:crypto');
    const commandId = randomUUID();
    const idempotencyKey = requiredString(command.idempotencyKey, 'idempotencyKey');
    const record = {
      schemaVersion: 1, commandId, idempotencyKey, connectorId, accountId: 'virtual',
      target: { connectorId, accountId: 'virtual' }, mode: 'PAPER', simulationOnly: true,
      executionTarget: 'VIRTUAL', commandType: String(command.commandType || '').toUpperCase(),
      decisionId: command.decisionId, positionIntentId: command.positionIntentId,
      symbol: String(command.symbol || '').toUpperCase(), direction: String(command.direction || '').toUpperCase(),
      volume: command.volume, stopLoss: command.stopLoss ?? null, takeProfit: command.takeProfit ?? null,
      positionId: command.positionId ?? null, riskApproval: command.riskApproval,
      auditReason: command.auditReason, createdAt: new Date(now).toISOString(),
      issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + ttlMs).toISOString(),
      status: 'READY', attemptCount: 0, stateHistory: [{ state: 'READY', at: new Date(now).toISOString(), reason: 'PAPER_SIMULATION_READY' }]
    };
    const { validateCommand } = await import('../execution/command.validator.js');
    const validation = validateCommand(record, { now, expectedConnectorId: connectorId, expectedMode: 'PAPER', expectedAccountId: 'virtual' });
    if (!validation.valid) throw new Error(`Invalid simulation command: ${validation.errors.join(', ')}`);
    const path = paths.commands(connectorId);
    const saved = await this.database.transaction(path, current => {
      const records = current && typeof current === 'object' ? current : {};
      const prior = Object.values(records).find(item => item?.idempotencyKey === idempotencyKey);
      if (prior) return records;
      return { ...records, [commandId]: record };
    });
    const records = saved?.value || {};
    return Object.values(records).find(item => item?.idempotencyKey === idempotencyKey) || record;
  }

  /** Claim one fresh, eligible PAPER simulation command. */
  async claimCommand({ connectorId, accountId = 'virtual', mode = this.mode } = {}) {
    const id = requiredString(connectorId, 'connectorId');
    if (this.mode !== 'PAPER') {
      if (!this.brokerExecution) throw new Error('Broker execution is not configured.');
      return this.brokerExecution.claimCommand({ connectorId: id, accountId, mode });
    }
    if (mode !== 'PAPER' || accountId !== 'virtual') throw new Error('Only PAPER virtual simulation commands can be claimed.');
    const connector = await this.connectors.getConnector(id);
    if (!connector || connector.disabled === true || connector.mode !== 'PAPER') throw new Error('Registered PAPER connector is not ready.');
    const heartbeat = Date.parse(connector.lastHeartbeatAt || '');
    const maxAge = this.heartbeatService.maxAgeMs;
    const now = Date.now();
    if (!Number.isFinite(heartbeat) || now - heartbeat > maxAge || heartbeat > now + 30000) throw new Error('Connector heartbeat is stale or invalid.');
    const result = await this.database.transaction(paths.commands(id), current => {
      const records = current && typeof current === 'object' ? current : {};
      let changed = false;
      for (const [key, item] of Object.entries(records)) {
        if (item?.status === 'READY' && Date.parse(item.expiresAt) <= now) {
          records[key] = { ...item, status: 'EXPIRED', updatedAt: new Date(now).toISOString(), stateHistory: [...(item.stateHistory || []), { state: 'EXPIRED', at: new Date(now).toISOString(), reason: 'TTL_EXPIRED' }] };
          changed = true;
        }
      }
      const eligible = Object.values(records).filter(item => item?.simulationOnly === true && item.executionTarget === 'VIRTUAL' && item.status === 'READY' && item.connectorId === id && item.accountId === 'virtual' && item.mode === 'PAPER' && Date.parse(item.expiresAt) > now).sort((a,b) => Date.parse(a.createdAt)-Date.parse(b.createdAt));
      if (!eligible.length) return changed ? records : undefined;
      const item = eligible[0];
      records[item.commandId] = { ...item, status: 'CLAIMED', claim: { connectorId: id, accountId: 'virtual', claimedAt: new Date(now).toISOString(), leaseUntil: new Date(Math.min(Date.parse(item.expiresAt), now + 30000)).toISOString() }, attemptCount: Number(item.attemptCount || 0) + 1, updatedAt: new Date(now).toISOString(), stateHistory: [...(item.stateHistory || []), { state: 'CLAIMED', at: new Date(now).toISOString(), reason: 'FRESH_CONNECTOR_CLAIM' }] };
      return records;
    });
    if (!result?.committed || !result.value) return null;
    return Object.values(result.value).find(item => item?.status === 'CLAIMED' && item?.claim?.connectorId === id && item?.claim?.claimedAt === new Date(now).toISOString()) || null;
  }

  async recordCommandAcknowledgement({ connectorId, commandId, accountId = 'virtual', mode = this.mode, acknowledgement = {} } = {}) {
    const id = requiredString(connectorId, 'connectorId'); const cid = requiredString(commandId, 'commandId');
    if (this.mode !== 'PAPER') {
      if (!this.brokerExecution || mode !== this.mode) throw new Error('Broker acknowledgement mode mismatch.');
      return this.brokerExecution.recordCommandAcknowledgement({ connectorId: id, commandId: cid, accountId, mode, acknowledgement });
    }
    if (mode !== 'PAPER' || accountId !== 'virtual') throw new Error('Only PAPER simulation acknowledgements are accepted.');
    if (typeof acknowledgement.preflightAccepted !== 'boolean') throw new Error('preflightAccepted must be an explicit boolean.');
    const now = Date.now(); const path = `${paths.commands(id)}/${cid}`;
    const result = await this.database.transaction(path, current => {
      if (!current || current.connectorId !== id || current.accountId !== 'virtual' || current.mode !== 'PAPER' || current.simulationOnly !== true) return;
      if (current.status === (acknowledgement.preflightAccepted ? 'ACKNOWLEDGED' : 'REJECTED')) return current;
      if (current.status !== 'CLAIMED' || Date.parse(current.expiresAt) <= now) return;
      const status = acknowledgement.preflightAccepted ? 'ACKNOWLEDGED' : 'REJECTED';
      return { ...current, status, acknowledgement: { accepted: acknowledgement.preflightAccepted, reason: String(acknowledgement.reason || '').slice(0, 500), receivedAt: new Date(now).toISOString() }, updatedAt: new Date(now).toISOString(), stateHistory: [...(current.stateHistory || []), { state: status, at: new Date(now).toISOString(), reason: 'PAPER_CONNECTOR_ACKNOWLEDGEMENT' }] };
    });
    if (!result?.committed || !result.value) throw new Error('Command is not claimable or its connector/account binding mismatched.');
    return { accepted: true, commandId: cid, status: result.value.status, receivedAt: new Date(now).toISOString() };
  }

  async recordExecutionResult({ connectorId, commandId, accountId = 'virtual', mode = this.mode, resultStatus, result = {}, brokerResult } = {}) {
    const id = requiredString(connectorId, 'connectorId'); const cid = requiredString(commandId, 'commandId');
    if (this.mode !== 'PAPER') {
      if (!this.brokerExecution || mode !== this.mode) throw new Error('Broker execution mode mismatch.');
      return this.brokerExecution.recordExecutionResult({ connectorId: id, commandId: cid, accountId, mode, resultStatus, brokerResult });
    }
    if (mode !== 'PAPER' || accountId !== 'virtual') throw new Error('Broker execution results are prohibited; PAPER virtual results only.');
    if (brokerResult !== undefined) throw new Error('brokerResult is prohibited for PAPER simulation.');
    const status = String(resultStatus || '').toUpperCase();
    if (!['FILLED', 'REJECTED'].includes(status)) throw new Error('PAPER result status must be FILLED or REJECTED.');
    if (!result || typeof result !== 'object' || Array.isArray(result) || Object.keys(result).length > 30 || Object.keys(result).some(key => /broker|ticket|order.?id|execution.?price|fill.?price/i.test(key))) throw new Error('Invalid or broker-specific simulation result.');
    const now = Date.now(); const path = `${paths.commands(id)}/${cid}`;
    const saved = await this.database.transaction(path, current => {
      if (!current || current.connectorId !== id || current.accountId !== 'virtual' || current.mode !== 'PAPER' || current.simulationOnly !== true) return;
      if (current.status === status) return current;
      if (!['ACKNOWLEDGED', 'ACCEPTED'].includes(current.status) || Date.parse(current.expiresAt) <= now) return;
      return { ...current, status, result: { ...result, recordedAt: new Date(now).toISOString() }, updatedAt: new Date(now).toISOString(), stateHistory: [...(current.stateHistory || []), { state: status, at: new Date(now).toISOString(), reason: 'PAPER_SIMULATION_RESULT' }] };
    });
    if (!saved?.committed || !saved.value) throw new Error('Command cannot accept this result or binding mismatched.');
    return { accepted: true, commandId: cid, status: saved.value.status, result: saved.value.result };
  }

  async ingestSymbolMetadata({ connectorId, accountId, symbol, metadata = {} } = {}) {
    const id = requiredString(connectorId, 'connectorId');
    const normalizedSymbol = requiredString(symbol, 'symbol', 32).toUpperCase();
    if (!this.symbols.has(normalizedSymbol)) throw new Error('Unsupported symbol for broker metadata.');
    const account = await this.getBoundAccount(id);
    if (!account || account.accountId !== accountId) throw new Error('Broker account binding mismatch.');
    const required = ['tickSize', 'tickValuePerLot', 'contractSize', 'volumeMin', 'volumeMax', 'volumeStep', 'point', 'digits'];
    for (const key of required) if (!Number.isFinite(Number(metadata[key])) || Number(metadata[key]) <= 0) throw new Error(`Missing or invalid broker symbol metadata: ${key}.`);
    if (Number(metadata.volumeMax) < Number(metadata.volumeMin) || Number(metadata.volumeStep) > Number(metadata.volumeMax)) throw new Error('Broker volume bounds are inconsistent.');
    if (typeof metadata.profitCurrency !== 'string' || !metadata.profitCurrency.trim() || typeof metadata.currencyConversionRequired !== 'boolean') throw new Error('Profit currency and conversion requirement are required.');
    if (metadata.currencyConversionRequired && (!Number.isFinite(Number(metadata.accountCurrencyConversionRate)) || Number(metadata.accountCurrencyConversionRate) <= 0)) throw new Error('Required account-currency conversion rate is missing.');
    if (!Array.isArray(metadata.allowedOrderTypes) || metadata.allowedOrderTypes.length === 0 || metadata.allowedOrderTypes.some(value => !['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'].includes(value))) throw new Error('Explicit supported broker order types are required.');
    const record = { schemaVersion: 1, connectorId: id, accountId, mode: this.mode, symbol: normalizedSymbol, metadata: { tickSize: Number(metadata.tickSize), tickValuePerLot: Number(metadata.tickValuePerLot), contractSize: Number(metadata.contractSize), profitCurrency: metadata.profitCurrency.trim().toUpperCase(), accountCurrencyConversionRate: metadata.accountCurrencyConversionRate == null ? null : Number(metadata.accountCurrencyConversionRate), volumeMin: Number(metadata.volumeMin), volumeMax: Number(metadata.volumeMax), volumeStep: Number(metadata.volumeStep), point: Number(metadata.point), digits: Number(metadata.digits), stopsLevel: Number(metadata.stopsLevel ?? 0), freezeLevel: Number(metadata.freezeLevel ?? 0), marginPerLot: metadata.marginPerLot == null ? null : Number(metadata.marginPerLot), allowedOrderTypes: metadata.allowedOrderTypes }, receivedAt: new Date().toISOString() };
    await this.database.set(paths.brokerMetadata(id, normalizedSymbol), record);
    return { accepted: true, connectorId: id, accountId, mode: this.mode, symbol: normalizedSymbol, receivedAt: record.receivedAt };
  }

  async getReconciliationSnapshot({ connectorId, accountId = 'virtual' } = {}) {
    const id = requiredString(connectorId, 'connectorId');
    if (this.mode === 'PAPER') {
      if (accountId !== 'virtual') throw new Error('PAPER reconciliation is bound to the virtual account.');
      const connector = await this.connectors.getConnector(id);
      if (!connector || connector.disabled) throw new Error('Registered, enabled connector is required.');
      const commands = await this.database.get(paths.commands(id)) || {};
      return { connectorId: id, accountId: 'virtual', mode: 'PAPER', checkedAt: new Date().toISOString(), commands: Object.values(commands).filter(item => item?.simulationOnly === true && item.executionTarget === 'VIRTUAL') };
    }
    const account = await this.getBoundAccount(id);
    if (!account || account.accountId !== accountId) throw new Error('Broker account binding mismatch.');
    const canonical = await this.database.get(paths.commands(id)) || {};
    const legacy = await this.database.get(`${DB_PATHS.legacyBrokerCommandRoot}/${id}`) || {};
    const merged = { ...legacy, ...canonical };
    const commands = selectBrokerReconciliationCommands(merged, { mode: this.mode, accountId });
    const result = { connectorId: id, accountId, mode: this.mode, checkedAt: new Date().toISOString(), accountSnapshotAt: account.receivedAt, positions: account.positions || [], pendingOrders: account.pendingOrders || [], recentDeals: account.recentDeals || [], commands };
    await this.database.set(paths.brokerReconciliation(this.mode, accountId), { ...result, commandCount: commands.length });
    return result;
  }

}

export default ConnectorService;

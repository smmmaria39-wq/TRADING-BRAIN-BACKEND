
// ===============================================
// File: src/services/connector.service.js
// Purpose: Register MT5 connectors, record heartbeats
//          ingest candles, bind broker accounts and manage safe commands.
// ===============================================
import { databaseService } from '../database/database.service.js';
import { environment, isExecutionEnabled } from '../config/environment.js';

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
    const previous = await this.database.get(`broker_accounts/${id}`);
    if (previous?.accountId && previous.accountId !== accountId) throw new Error('Stored broker account binding mismatch.');
    await this.database.set(`broker_accounts/${id}`, record);
    await this.connectors.updateConnector(id, { accountId, accountType, mode: this.mode, accountSnapshotAt: now, accountSnapshotFresh: true });
    return { accepted: true, connectorId: id, accountId, accountType, mode: this.mode, verified: true, receivedAt: now, positionCount: positions.length, pendingOrderCount: pendingOrders.length, recentDealCount: recentDeals.length };
  }

  async getBoundAccount(connectorId) {
    const id = requiredString(connectorId, 'connectorId');
    const connector = await this.connectors.getConnector(id);
    if (!connector || !connector.accountId) return null;
    const account = await this.database.get(`broker_accounts/${id}`);
    if (!account || account.accountId !== connector.accountId || account.mode !== this.mode || account.verified !== true) return null;
    return account;
  }

  /** Atomically claim at most one ready, unexpired command for this connector/account. */
  async claimCommand({ connectorId, accountId, mode } = {}) {
    const id = requiredString(connectorId, 'connectorId');
    if (mode !== this.mode) throw new Error('Requested command mode does not match backend runtime mode.');
    if (this.mode === 'PAPER' || !isExecutionEnabled(this.mode)) throw new Error('Broker command delivery is disabled for the selected runtime mode.');
    const connector = await this.connectors.getConnector(id);
    const account = await this.getBoundAccount(id);
    if (!connector || connector.disabled === true || !account || account.accountId !== accountId || connector.accountId !== accountId) throw new Error('Authenticated connector/account binding is not ready.');
    const now = Date.now();
    const result = await this.database.transaction(`commands/${id}`, current => {
      const records = current && typeof current === 'object' ? current : {};
      const eligible = Object.values(records).filter(item => item && item.commandType && item.status === 'READY' && item.connectorId === id && item.accountId === accountId && item.mode === this.mode && Date.parse(item.expiresAt) > now).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      if (!eligible.length) return records;
      const command = eligible[0];
      records[command.commandId] = { ...command, status: 'CLAIMED', claim: { connectorId: id, accountId, claimedAt: new Date(now).toISOString(), leaseUntil: new Date(Math.min(Date.parse(command.expiresAt), now + 30000)).toISOString() }, attemptCount: Number(command.attemptCount || 0) + 1, updatedAt: new Date(now).toISOString(), stateHistory: [...(command.stateHistory || []), { state: 'CLAIMED', at: new Date(now).toISOString(), reason: 'CONNECTOR_CLAIM' }] };
      return records;
    });
    const records = result?.value || {};
    const claimed = Object.values(records).find(item => item?.status === 'CLAIMED' && item?.claim?.connectorId === id && item?.claim?.claimedAt === new Date(now).toISOString());
    return claimed || null;
  }

  async recordCommandAcknowledgement({ connectorId, commandId, accountId, mode, acknowledgement = {} } = {}) {
    const id = requiredString(connectorId, 'connectorId'); const cid = requiredString(commandId, 'commandId');
    if (typeof acknowledgement.preflightAccepted !== 'boolean') throw new Error('preflightAccepted must be an explicit boolean.');
    if (mode !== this.mode || this.mode === 'PAPER') throw new Error('Command mode is not eligible for broker acknowledgement.');
    const account = await this.getBoundAccount(id);
    if (!account || account.accountId !== accountId) throw new Error('Broker account binding mismatch.');
    const path = `commands/${id}/${cid}`; const now = Date.now();
    const result = await this.database.transaction(path, current => {
      if (!current || current.connectorId !== id || current.accountId !== accountId || current.mode !== this.mode || !current.commandType) return;
      if (!['CLAIMED', 'SUBMITTED', 'UNKNOWN'].includes(current.status)) return;
      return { ...current, status: acknowledgement.preflightAccepted === false ? 'REJECTED' : 'SUBMITTED', acknowledgement: { type: 'PREFLIGHT_ACKNOWLEDGEMENT', receivedAt: new Date(now).toISOString(), accepted: acknowledgement.preflightAccepted !== false, reason: String(acknowledgement.reason || '').slice(0, 500) }, issuedAt: current.issuedAt || new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), stateHistory: [...(current.stateHistory || []), { state: acknowledgement.preflightAccepted === false ? 'REJECTED' : 'SUBMITTED', at: new Date(now).toISOString(), reason: 'CONNECTOR_ACKNOWLEDGEMENT' }] };
    });
    if (!result?.committed || !result.value) throw new Error('Command is missing, not claimable, or account/mode-bound incorrectly.');
    return { accepted: true, commandId: cid, status: result.value.status, receivedAt: new Date(now).toISOString() };
  }

  async recordExecutionResult({ connectorId, commandId, accountId, mode, resultStatus, brokerResult } = {}) {
    const id = requiredString(connectorId, 'connectorId'); const cid = requiredString(commandId, 'commandId');
    const normalizedStatus = String(resultStatus || '').toUpperCase();
    if (!['ACCEPTED', 'FILLED', 'REJECTED', 'UNKNOWN'].includes(normalizedStatus)) throw new Error('Invalid execution result status.');
    if (mode !== this.mode || this.mode === 'PAPER') throw new Error('Execution result mode mismatch.');
    if (!brokerResult || typeof brokerResult !== 'object' || Array.isArray(brokerResult)) throw new Error('Broker result object is required.');
    const account = await this.getBoundAccount(id); if (!account || account.accountId !== accountId) throw new Error('Broker account binding mismatch.');
    const path = `commands/${id}/${cid}`; const now = Date.now();
    const result = await this.database.transaction(path, current => {
      if (!current || current.connectorId !== id || current.accountId !== accountId || current.mode !== this.mode || !current.commandType) return;
      if (!['SUBMITTED', 'ACCEPTED', 'UNKNOWN'].includes(current.status)) return;
      return { ...current, status: normalizedStatus, brokerResult: { ...brokerResult, recordedAt: new Date(now).toISOString() }, updatedAt: new Date(now).toISOString(), stateHistory: [...(current.stateHistory || []), { state: normalizedStatus, at: new Date(now).toISOString(), reason: 'BROKER_EXECUTION_RESULT' }] };
    });
    if (!result?.committed || !result.value) throw new Error('Command cannot accept this result or command/account binding mismatched.');
    return { accepted: true, commandId: cid, status: result.value.status, brokerResult: result.value.brokerResult };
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
    await this.database.set(`broker_symbol_metadata/${id}/${normalizedSymbol}`, record);
    return { accepted: true, connectorId: id, accountId, mode: this.mode, symbol: normalizedSymbol, receivedAt: record.receivedAt };
  }

  async getReconciliationSnapshot({ connectorId, accountId } = {}) {
    const id = requiredString(connectorId, 'connectorId'); const account = await this.getBoundAccount(id);
    if (!account || account.accountId !== accountId) throw new Error('Broker account binding mismatch.');
    const commands = await this.database.get(`commands/${id}`) || {};
    return { connectorId: id, accountId, mode: this.mode, checkedAt: new Date().toISOString(), accountSnapshotAt: account.receivedAt, positions: account.positions, pendingOrders: account.pendingOrders, recentDeals: account.recentDeals, commands: Object.values(commands).filter(item => item && item.commandType && ['SUBMITTED', 'ACCEPTED', 'FILLED', 'UNKNOWN'].includes(item.status)) };
  }

}

export default ConnectorService;


// ===============================================
// File: src/services/connector.service.js
// Purpose: Register MT5 connectors, record heartbeats
//          and ingest validated completed market candles.
// ===============================================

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
    notificationService = null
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
      mode: 'PAPER'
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
      mode: 'PAPER'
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
}

export default ConnectorService;

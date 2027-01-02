// ===============================================
// File: src/execution/broker/broker-trading.service.js
// Purpose: DEMO / LIVE pipeline: closed candle -> rule -> risk -> command,
//          then claim by the MT5 connector, broker result and reconciliation.
//
// Command states: PENDING -> CLAIMED -> FILLED | PARTIAL | ACCEPTED | REJECTED | UNKNOWN
//                 PENDING -> EXPIRED
// A claimed command is never delivered a second time.
// ===============================================
import { createHash, randomUUID } from 'node:crypto';
import { RULES, indicatorsFor, decide } from './rules.js';
import { evaluateRisk } from './risk.js';
import { DB_PATHS, paths } from '../../database/database.schema.js';

const SYMBOLS = ['EURUSD', 'GBPUSD', 'XAUUSD'];
const COMMAND_TTL_MS = 60_000;
const SNAPSHOT_MAX_AGE_MS = 90_000;
const METADATA_MAX_AGE_MS = 120_000;
const CANDLE_MAX_AGE_MS = 10 * 60_000;
const UNKNOWN_AFTER_MS = 60_000;
const NOT_AT_BROKER_AFTER_MS = 10 * 60_000;

// Canonical command lifecycle path; PAPER and broker records coexist by mode/simulationOnly discriminator.
const root = connectorId => paths.commands(connectorId);
const legacyRoot = connectorId => `${DB_PATHS.legacyBrokerCommandRoot}/${connectorId}`;
const accountPath = (mode, accountId) => paths.brokerAccount(mode, accountId);
const tagOf = commandId => `TB-${commandId}`;
const hash = parts => createHash('sha256').update(parts.join(':')).digest('hex');
const iso = ms => new Date(ms).toISOString();

export class BrokerTradingService {
  constructor({ mode, policy, database, marketDataRepository, decisionsRepository, getConnector, getSettings, executionEnabled, clock = () => Date.now() }) {
    if (!['DEMO', 'LIVE'].includes(mode)) throw new Error('BrokerTradingService requires DEMO or LIVE mode.');
    Object.assign(this, { mode, policy, database, marketDataRepository, decisionsRepository, getConnector, getSettings, executionEnabled, clock });
    this.queue = Promise.resolve();
  }

  // One-time, non-destructive bridge for records written by earlier versions.
  // Canonical writes go to commands/{connectorId}; legacy records remain in place.
  async migrateLegacyCommands(connectorId) {
    const legacy = await this.database.get(legacyRoot(connectorId));
    if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return;
    await this.database.transaction(root(connectorId), current => ({ ...legacy, ...(current && typeof current === 'object' ? current : {}) }));
  }

  // One decision at a time, so two symbols cannot both use the same risk budget.
  serial(task) {
    const result = this.queue.then(task, task);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Returns everything needed to trade, or the reason trading is blocked. */
  async tradingContext() {
    if (!this.executionEnabled()) return { blocked: `${this.mode}_EXECUTION_DISABLED` };
    if (!this.policy.configured) return { blocked: `RISK_POLICY_INCOMPLETE:${this.policy.problems.join(',')}` };

    const settings = await this.getSettings();
    if (settings.enabled !== true) return { blocked: 'BOT_NOT_ENABLED' };
    if (settings.paused === true) return { blocked: 'BOT_PAUSED' };
    if (settings.emergencyStop === true) return { blocked: 'EMERGENCY_STOP' };

    const connector = await this.getConnector();
    if (!connector?.connectorId || !connector.accountId) return { blocked: 'CONNECTOR_NOT_READY' };

    const account = await this.database.get(accountPath(this.mode, connector.accountId))
      || await this.database.get(`${DB_PATHS.legacyBrokerAccountRoot}/${connector.connectorId}`);
    const expectedType = this.mode === 'LIVE' ? 'REAL' : 'DEMO';
    if (!account || account.mode !== this.mode || account.accountType !== expectedType || account.accountId !== connector.accountId) {
      return { blocked: 'ACCOUNT_NOT_VERIFIED' };
    }
    if (!(this.clock() - Date.parse(account.receivedAt) <= SNAPSHOT_MAX_AGE_MS)) return { blocked: 'ACCOUNT_SNAPSHOT_STALE' };

    // Firebase does not store empty arrays: a verified snapshot with no
    // positions or orders is read back without those fields.
    return { connector, account: { ...account, positions: account.positions || [], pendingOrders: account.pendingOrders || [] } };
  }

  async metadataFor(connectorId, accountId) {
    const stored = await this.database.get(`${DB_PATHS.legacyBrokerMetadataRoot}/${connectorId}`) || {};
    return Object.fromEntries(Object.entries(stored)
      .filter(([, item]) => item.mode === this.mode && item.accountId === accountId && this.clock() - Date.parse(item.receivedAt) <= METADATA_MAX_AGE_MS)
      .map(([symbol, item]) => [symbol, item.metadata]));
  }

  processClosedM5Candle({ symbol, candleId }) {
    return this.serial(() => this.evaluateCandle(String(symbol).toUpperCase(), String(candleId)));
  }

  async evaluateCandle(symbol, candleId) {
    if (!SYMBOLS.includes(symbol)) return { status: 'SKIPPED', reason: 'UNSUPPORTED_SYMBOL' };

    const decisionId = hash([this.mode, 'broker', symbol, candleId]);
    const existing = await this.decisionsRepository.getDecision(symbol, decisionId);
    if (existing) return { status: 'COMPLETED', decision: existing };

    const now = this.clock();
    const completed = rows => rows.filter(row => row.completed === true && Date.parse(row.closeTime) <= now);
    const [rows5, rows15] = await Promise.all([
      this.marketDataRepository.getCandles(symbol, 'M5', 300),
      this.marketDataRepository.getCandles(symbol, 'M15', 300)
    ]);

    const m5 = completed(rows5);
    const latest = m5.at(-1);
    if (!latest || latest.candleId !== candleId) return { status: 'SKIPPED', reason: 'M5_TRIGGER_CANDLE_MISMATCH' };
    const close5 = Date.parse(latest.closeTime);
    if (now - close5 > CANDLE_MAX_AGE_MS) return { status: 'SKIPPED', reason: 'M5_DATA_STALE' };

    const m15 = completed(rows15).filter(row => Date.parse(row.closeTime) <= close5);
    if (m5.length < 60 || m15.length < 60) return { status: 'SKIPPED', reason: 'INSUFFICIENT_HISTORY' };
    if (close5 - Date.parse(m15.at(-1).closeTime) >= 30 * 60_000) return { status: 'SKIPPED', reason: 'M15_DATA_STALE' };

    const signal = decide(indicatorsFor(m5), indicatorsFor(m15));
    const base = {
      decisionId, symbol, mode: this.mode, executionMode: this.mode, configVersion: RULES.version,
      createdAt: iso(now), expiresAt: iso(now + COMMAND_TTL_MS)
    };
    const noTrade = async reasons => {
      const record = {
        ...base, direction: 'NONE', status: 'NO_CANDIDATE', outcome: 'NO_CANDIDATE',
        signal: signal.direction, reason: reasons[0], rejectionReasons: reasons,
        timeframes: { M5: { candleId }, M15: { candleId: m15.at(-1).candleId } }
      };
      return { status: 'COMPLETED', decision: await this.decisionsRepository.saveDecision(record) };
    };

    if (!signal.direction) return noTrade(signal.reasons);

    const context = await this.tradingContext();
    if (context.blocked) return noTrade([context.blocked]);

    const { connector, account } = context;
    await this.migrateLegacyCommands(connector.connectorId);
    const commands = await this.database.get(root(connector.connectorId)) || {};
    const snapshotAt = Date.parse(account.receivedAt);
    const reserved = Object.values(commands).filter(item =>
      item.mode === this.mode && item.simulationOnly !== true && (
        (item.status === 'PENDING' && Date.parse(item.expiresAt) > now) ||
        ['CLAIMED', 'ACKNOWLEDGED', 'UNKNOWN', 'ACCEPTED'].includes(item.status) ||
        (['FILLED', 'PARTIAL'].includes(item.status) && Date.parse(item.resultAt) >= snapshotAt)
      ));

    const day = await this.database.get(`${DB_PATHS.legacyBrokerDayRoot}/${connector.connectorId}`);
    const risk = evaluateRisk({
      policy: this.policy, symbol, stopDistance: signal.stopDistance, account,
      dayStartEquity: day?.date === iso(now).slice(0, 10) ? day.startEquity : null,
      metadata: await this.metadataFor(connector.connectorId, account.accountId),
      reserved
    });
    if (this.policy.tiered) base.riskTier = this.policy.limitsFor(account).tier;
    if (!risk.allowed) return noTrade(risk.reasons);

    const entry = Number(latest.close);
    const sign = signal.direction === 'BUY' ? 1 : -1;
    const commandId = hash([this.mode, account.accountId, symbol, candleId]).slice(0, 24);
    const command = {
      commandId, connectorId: connector.connectorId, accountId: account.accountId, mode: this.mode,
      decisionId, symbol, direction: signal.direction, volume: risk.volume,
      referencePrice: entry,
      stopDistance: signal.stopDistance,
      takeProfitDistance: signal.takeProfitDistance,
      maxSpread: signal.stopDistance * RULES.maxSpreadFractionOfStop,
      maxPriceDrift: signal.stopDistance * RULES.maxDriftFractionOfStop,
      riskAmount: risk.riskAmount, marginUsed: risk.marginUsed,
      createdAt: iso(now), expiresAt: iso(now + COMMAND_TTL_MS), status: 'PENDING'
    };

    const decision = await this.decisionsRepository.saveDecision({
      ...base, direction: signal.direction, status: 'CANDIDATE', outcome: 'CANDIDATE', active: false,
      timeframeAgreement: true,
      timeframes: { M5: { candleId, direction: signal.direction }, M15: { candleId: m15.at(-1).candleId, direction: signal.direction } },
      tradePlan: {
        entryPrice: entry,
        stopLoss: entry - sign * signal.stopDistance,
        takeProfit: entry + sign * signal.takeProfitDistance
      },
      confidence: { overall: 100, method: 'ALL_RULES_PASSED' },
      commandId, volume: risk.volume
    });

    await this.database.transaction(root(connector.connectorId), current =>
      current?.[commandId] ? current : { ...(current || {}), [commandId]: command });

    return { status: 'COMPLETED', decision, command };
  }

  /** The connector takes the oldest pending command. All gates are rechecked here. */
  async claimCommand({ connectorId, accountId, mode }) {
    const context = await this.tradingContext();
    if (context.blocked || mode !== this.mode || context.connector.connectorId !== connectorId || context.account.accountId !== accountId) return null;

    await this.migrateLegacyCommands(connectorId);
    const now = this.clock();
    const claimToken = randomUUID();
    const result = await this.database.transaction(root(connectorId), current => {
      if (current === null) return null;
      const records = { ...current };
      for (const [id, item] of Object.entries(records)) {
        if (item.status === 'PENDING' && Date.parse(item.expiresAt) <= now) records[id] = { ...item, status: 'EXPIRED' };
      }
      const next = Object.values(records)
        .filter(item => item.simulationOnly !== true && item.status === 'PENDING' && item.connectorId === connectorId && item.accountId === accountId && item.mode === mode)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (next) records[next.commandId] = { ...next, status: 'CLAIMED', claimToken, claimedAt: iso(now) };
      return records;
    });

    const claimed = Object.values(result.value || {}).find(item => item.claimToken === claimToken);
    if (!claimed) return null;

    const { commandId, symbol, direction, volume, referencePrice, stopDistance, takeProfitDistance, maxSpread, maxPriceDrift, expiresAt } = claimed;
    return {
      commandId, symbol, direction, volume, referencePrice, stopDistance, takeProfitDistance, maxSpread, maxPriceDrift,
      ttlSeconds: Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1000))
    };
  }

  async recordCommandAcknowledgement({ connectorId, commandId, accountId, mode, acknowledgement = {} } = {}) {
    if (mode !== this.mode || !['DEMO', 'LIVE'].includes(mode)) throw new Error('Broker acknowledgement mode mismatch.');
    if (typeof acknowledgement.preflightAccepted !== 'boolean') throw new Error('preflightAccepted must be an explicit boolean.');
    if (!/^[a-f0-9]{24}$/.test(String(commandId))) throw Object.assign(new Error('Invalid command ID.'), { status: 400 });
    await this.migrateLegacyCommands(connectorId);
    const now = this.clock();
    const status = acknowledgement.preflightAccepted ? 'ACKNOWLEDGED' : 'REJECTED';
    const saved = await this.database.transaction(`${root(connectorId)}/${commandId}`, current => {
      if (!current || current.connectorId !== connectorId || current.accountId !== accountId || current.mode !== mode || current.simulationOnly === true) return current;
      if (current.status === status) return current;
      if (current.status !== 'CLAIMED' || Date.parse(current.expiresAt) <= now) return current;
      return { ...current, status, acknowledgement: { accepted: acknowledgement.preflightAccepted, reason: String(acknowledgement.reason || '').slice(0, 500), receivedAt: iso(now) }, updatedAt: iso(now) };
    });
    const record = saved?.value;
    if (!record || record.connectorId !== connectorId || record.accountId !== accountId || record.mode !== mode || record.status !== status) {
      throw Object.assign(new Error('Command is not claimable or connector/account binding mismatched.'), { status: 409, code: 'COMMAND_NOT_CLAIMED' });
    }
    return { accepted: true, commandId, status, receivedAt: iso(now) };
  }

  async recordExecutionResult({ connectorId, commandId, accountId, mode, resultStatus, brokerResult = {} }) {
    let status = String(resultStatus || '').toUpperCase();
    if (!['FILLED', 'ACCEPTED', 'REJECTED', 'UNKNOWN', 'PARTIAL'].includes(status)) throw Object.assign(new Error('Unsupported result status.'), { status: 400 });
    if (!/^[a-f0-9]{24}$/.test(String(commandId))) throw Object.assign(new Error('Invalid command ID.'), { status: 400 });

    await this.migrateLegacyCommands(connectorId);
    const text = value => String(value ?? '').slice(0, 200);
    const report = {
      retcode: Number(brokerResult?.retcode) || 0,
      message: text(brokerResult?.message),
      order: text(brokerResult?.order),
      deal: text(brokerResult?.deal),
      price: Number(brokerResult?.price) || 0,
      volume: Number(brokerResult?.volume) || 0
    };
    const existing = await this.database.get(`${root(connectorId)}/${commandId}`);
    // The MT5 connector v1.20 maps DONE_PARTIAL to FILLED. Preserve the
    // actual volume truth by downgrading that result when the reported volume
    // is positive but smaller than the approved command volume.
    if (status === 'FILLED' && Number(existing?.volume) > 0 && report.volume > 0 && report.volume + 1e-8 < Number(existing.volume)) status = 'PARTIAL';

    const saved = await this.database.transaction(`${root(connectorId)}/${commandId}`, current => {
      if (current === null) return null;
      if (current.connectorId !== connectorId || current.accountId !== accountId || current.mode !== mode || current.simulationOnly === true) return current;
      if (['FILLED', 'REJECTED', 'EXPIRED'].includes(current.status)) return current;
      if (!['CLAIMED', 'ACKNOWLEDGED', 'ACCEPTED', 'UNKNOWN'].includes(current.status)) return current;
      return { ...current, status, brokerResult: report, resultAt: iso(this.clock()) };
    });

    const record = saved.value;
    if (!record || record.accountId !== accountId || record.mode !== mode || !['FILLED', 'PARTIAL', 'ACCEPTED', 'REJECTED', 'UNKNOWN'].includes(record.status)) {
      throw Object.assign(new Error('Command not found or not claimed by this account.'), { status: 409, code: 'COMMAND_NOT_CLAIMED' });
    }
    return { accepted: true, commandId, status: record.status };
  }

  /** Called for every account snapshot: track day-start equity and reconcile. */
  async onAccountSnapshot(connectorId, account) {
    const now = this.clock();
    const date = iso(now).slice(0, 10);
    await this.database.transaction(`${DB_PATHS.legacyBrokerDayRoot}/${connectorId}`, current =>
      current?.date === date && current.accountId === account.accountId
        ? current
        : { date, accountId: account.accountId, startEquity: account.equity });

    await this.migrateLegacyCommands(connectorId);
    const positions = account.positions || [];
    await this.database.transaction(root(connectorId), current => {
      if (current === null) return null;
      const records = { ...current };
      for (const [id, item] of Object.entries(records)) {
        if (item.accountId !== account.accountId || item.mode !== this.mode || item.simulationOnly === true) continue;
        if (item.status === 'PENDING' && Date.parse(item.expiresAt) <= now) records[id] = { ...item, status: 'EXPIRED' };
        if (!['CLAIMED', 'ACKNOWLEDGED', 'UNKNOWN', 'ACCEPTED', 'PARTIAL'].includes(item.status)) continue;

        const age = now - Date.parse(item.claimedAt);
        const matchingPositions = positions.filter(entry => entry.comment === tagOf(id));
        const matchingOrders = (account.pendingOrders || []).filter(entry => entry.comment === tagOf(id));
        const matchingDeals = (account.recentDeals || []).filter(entry => entry.comment === tagOf(id));
        if (matchingPositions.length) {
          const observedVolume = matchingPositions.reduce((sum, entry) => sum + Number(entry.volume || 0), 0);
          const partial = Number(item.volume) > 0 && observedVolume > 0 && observedVolume + 1e-8 < Number(item.volume);
          records[id] = { ...item, status: partial ? 'PARTIAL' : 'FILLED', resultAt: iso(now), reconciled: partial ? 'PARTIAL_FILL_FOUND_AT_BROKER' : 'FOUND_AT_BROKER' };
        } else if (matchingDeals.length) {
          const observedVolume = matchingDeals.reduce((sum, entry) => sum + Number(entry.volume || 0), 0);
          const partial = Number(item.volume) > 0 && observedVolume > 0 && observedVolume + 1e-8 < Number(item.volume);
          records[id] = { ...item, status: partial ? 'PARTIAL' : 'FILLED', resultAt: iso(now), reconciled: partial ? 'PARTIAL_DEAL_VOLUME_FOUND_AT_BROKER' : 'FOUND_AT_BROKER' };
        } else if (matchingOrders.length) {
          records[id] = { ...item, status: 'ACCEPTED', resultAt: iso(now), reconciled: 'PENDING_ORDER_FOUND_AT_BROKER' };
        } else if (item.status !== 'PARTIAL' && age > NOT_AT_BROKER_AFTER_MS && !positions.some(p => p.symbol === item.symbol) && !(account.pendingOrders || []).some(order => order.symbol === item.symbol)) {
          records[id] = { ...item, status: 'REJECTED', resultAt: iso(now), reconciled: 'NOT_FOUND_AT_BROKER' };
        } else if (item.status === 'CLAIMED' && age > UNKNOWN_AFTER_MS) {
          records[id] = { ...item, status: 'UNKNOWN' };
        }
      }
      return records;
    });
  }
}

export default BrokerTradingService;

// ===============================================
// File: src/execution/broker/broker-trading.service.js
// Purpose: DEMO / LIVE pipeline: closed candle -> rule -> risk -> command,
//          then claim by the MT5 connector, broker result and reconciliation.
//
// Command states: PENDING -> CLAIMED -> FILLED | ACCEPTED | REJECTED | UNKNOWN
//                 PENDING -> EXPIRED
// A claimed command is never delivered a second time.
// ===============================================
import { createHash, randomUUID } from 'node:crypto';
import { RULES, indicatorsFor, decide } from './rules.js';
import { evaluateRisk } from './risk.js';

const SYMBOLS = ['EURUSD', 'GBPUSD', 'XAUUSD'];
const COMMAND_TTL_MS = 60_000;
const SNAPSHOT_MAX_AGE_MS = 90_000;
const METADATA_MAX_AGE_MS = 120_000;
const CANDLE_MAX_AGE_MS = 10 * 60_000;
const UNKNOWN_AFTER_MS = 60_000;
const NOT_AT_BROKER_AFTER_MS = 10 * 60_000;

const root = connectorId => `broker_commands/${connectorId}`;
const tagOf = commandId => `TB-${commandId}`;
const hash = parts => createHash('sha256').update(parts.join(':')).digest('hex');
const iso = ms => new Date(ms).toISOString();

export class BrokerTradingService {
  constructor({ mode, policy, database, marketDataRepository, decisionsRepository, getConnector, getSettings, executionEnabled, clock = () => Date.now() }) {
    if (!['DEMO', 'LIVE'].includes(mode)) throw new Error('BrokerTradingService requires DEMO or LIVE mode.');
    Object.assign(this, { mode, policy, database, marketDataRepository, decisionsRepository, getConnector, getSettings, executionEnabled, clock });
    this.queue = Promise.resolve();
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

    const account = await this.database.get(`broker_accounts/${connector.connectorId}`);
    const expectedType = this.mode === 'LIVE' ? 'REAL' : 'DEMO';
    if (!account || account.mode !== this.mode || account.accountType !== expectedType || account.accountId !== connector.accountId) {
      return { blocked: 'ACCOUNT_NOT_VERIFIED' };
    }
    if (!(this.clock() - Date.parse(account.receivedAt) <= SNAPSHOT_MAX_AGE_MS)) return { blocked: 'ACCOUNT_SNAPSHOT_STALE' };

    return { connector, account };
  }

  async metadataFor(connectorId, accountId) {
    const stored = await this.database.get(`broker_symbol_metadata/${connectorId}`) || {};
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
    const commands = await this.database.get(root(connector.connectorId)) || {};
    const snapshotAt = Date.parse(account.receivedAt);
    const reserved = Object.values(commands).filter(item =>
      (item.status === 'PENDING' && Date.parse(item.expiresAt) > now) ||
      ['CLAIMED', 'UNKNOWN', 'ACCEPTED'].includes(item.status) ||
      (item.status === 'FILLED' && Date.parse(item.resultAt) >= snapshotAt));

    const day = await this.database.get(`broker_day/${connector.connectorId}`);
    const risk = evaluateRisk({
      policy: this.policy, symbol, stopDistance: signal.stopDistance, account,
      dayStartEquity: day?.date === iso(now).slice(0, 10) ? day.startEquity : null,
      metadata: await this.metadataFor(connector.connectorId, account.accountId),
      reserved
    });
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

    const now = this.clock();
    const claimToken = randomUUID();
    const result = await this.database.transaction(root(connectorId), current => {
      if (current === null) return null;
      const records = { ...current };
      for (const [id, item] of Object.entries(records)) {
        if (item.status === 'PENDING' && Date.parse(item.expiresAt) <= now) records[id] = { ...item, status: 'EXPIRED' };
      }
      const next = Object.values(records)
        .filter(item => item.status === 'PENDING' && item.accountId === accountId && item.mode === mode)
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

  async recordExecutionResult({ connectorId, commandId, accountId, mode, resultStatus, brokerResult = {} }) {
    const status = String(resultStatus || '').toUpperCase();
    if (!['FILLED', 'ACCEPTED', 'REJECTED', 'UNKNOWN'].includes(status)) throw Object.assign(new Error('Unsupported result status.'), { status: 400 });
    if (!/^[a-f0-9]{24}$/.test(String(commandId))) throw Object.assign(new Error('Invalid command ID.'), { status: 400 });

    const text = value => String(value ?? '').slice(0, 200);
    const report = {
      retcode: Number(brokerResult?.retcode) || 0,
      message: text(brokerResult?.message),
      order: text(brokerResult?.order),
      deal: text(brokerResult?.deal),
      price: Number(brokerResult?.price) || 0,
      volume: Number(brokerResult?.volume) || 0
    };

    const saved = await this.database.transaction(`${root(connectorId)}/${commandId}`, current => {
      if (current === null) return null;
      if (current.accountId !== accountId || current.mode !== mode) return current;
      if (current.status === 'FILLED' || current.status === 'PENDING') return current;
      if (current.status === 'REJECTED' && status !== 'FILLED') return current;
      return { ...current, status, brokerResult: report, resultAt: iso(this.clock()) };
    });

    const record = saved.value;
    if (!record || record.accountId !== accountId || record.mode !== mode || record.status === 'PENDING') {
      throw Object.assign(new Error('Command not found or not claimed by this account.'), { status: 409, code: 'COMMAND_NOT_CLAIMED' });
    }
    return { accepted: true, commandId, status: record.status };
  }

  /** Called for every account snapshot: track day-start equity and reconcile. */
  async onAccountSnapshot(connectorId, account) {
    const now = this.clock();
    const date = iso(now).slice(0, 10);
    await this.database.transaction(`broker_day/${connectorId}`, current =>
      current?.date === date && current.accountId === account.accountId
        ? current
        : { date, accountId: account.accountId, startEquity: account.equity });

    const positions = account.positions || [];
    const evidence = [...positions, ...(account.pendingOrders || []), ...(account.recentDeals || [])];

    await this.database.transaction(root(connectorId), current => {
      if (current === null) return null;
      const records = { ...current };
      for (const [id, item] of Object.entries(records)) {
        if (item.accountId !== account.accountId) continue;
        if (item.status === 'PENDING' && Date.parse(item.expiresAt) <= now) records[id] = { ...item, status: 'EXPIRED' };
        if (!['CLAIMED', 'UNKNOWN', 'ACCEPTED'].includes(item.status)) continue;

        const age = now - Date.parse(item.claimedAt);
        if (evidence.some(entry => entry.comment === tagOf(id))) {
          records[id] = { ...item, status: 'FILLED', resultAt: iso(now), reconciled: 'FOUND_AT_BROKER' };
        } else if (age > NOT_AT_BROKER_AFTER_MS && !positions.some(p => p.symbol === item.symbol)) {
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

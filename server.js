// ===============================================
// File: server.js
// Purpose: Main TRADING_BRAIN backend entry point.
//          Initializes configuration, Firebase, Express,
//          backend services, API routes, security middleware
//          and graceful shutdown.
// ===============================================

import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';

import { randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Configuration
import {
  environment,
  isExecutionEnabled
} from './src/config/environment.js';

// Firebase and database
import { initializeFirebase } from './src/database/firebase.js';
import { databaseService } from './src/database/database.service.js';
import { DB_PATHS, paths } from './src/database/database.schema.js';

// Repositories
import { connectorRepository } from './src/database/connector.repository.js';
import { marketDataRepository } from './src/database/market-data.repository.js';
import { decisionsRepository } from './src/database/decisions.repository.js';
import { tradesRepository } from './src/database/trades.repository.js';
import { analyticsRepository } from './src/database/analytics.repository.js';
import { analysisRepository } from './src/database/analysis.repository.js';

// Backend services
import { ConnectorService } from './src/services/connector.service.js';
import { HeartbeatService } from './src/services/heartbeat.service.js';
import { MarketAnalysisService } from './src/services/market-analysis.service.js';
import { BrainEngine } from './src/brain/brain.engine.js';
import { BrainState } from './src/brain/brain.state.js';
import { StrategyManager } from './src/brain/strategy.manager.js';
import { ConfidenceEngine } from './src/brain/confidence.engine.js';
import { DecisionEngine } from './src/brain/decision.engine.js';
import { DecisionCoordinator } from './src/brain/decision.coordinator.js';
import { StrategyRegistry } from './src/strategies/strategy.registry.js';
import { TrendStrategy } from './src/strategies/trend.strategy.js';
import { BreakoutStrategy } from './src/strategies/breakout.strategy.js';
import { PriceActionStrategy } from './src/strategies/price-action.strategy.js';
import { ReversalStrategy } from './src/strategies/reversal.strategy.js';
import { TimeframeManager } from './src/timeframes/timeframe.manager.js';
import { M5Engine } from './src/timeframes/m5.engine.js';
import { M15Engine } from './src/timeframes/m15.engine.js';
import { PAPER_CONFIG, getModeReadiness } from './src/config/brain.config.js';
import { calculateEMA } from './src/indicators/ema.js';
import { calculateRSI } from './src/indicators/rsi.js';
import { calculateMACD } from './src/indicators/macd.js';
import { calculateATR } from './src/indicators/atr.js';
import { calculateADX } from './src/indicators/adx.js';
import { RiskEngine } from './src/risk/risk.engine.js';
import { SafetyGuard } from './src/risk/safety.guard.js';
import { LotSizeManager } from './src/risk/lot-size.manager.js';
import { StopLossManager } from './src/risk/stop-loss.manager.js';
import { ExposureManager } from './src/risk/exposure.manager.js';
import { DrawdownManager } from './src/risk/drawdown.manager.js';
import { PositionLimits } from './src/risk/position.limits.js';
import { AccountManager } from './src/account/account.manager.js';
import { assertValidAccount } from './src/account/account.validator.js';
import { CommandManager } from './src/execution/command.manager.js';
import { BrokerTradingService } from './src/execution/broker/broker-trading.service.js';
import { loadBrokerPolicy } from './src/config/broker-policy.js';
import { notificationService } from './src/services/notification.service.js';
import AuthenticationService, {
  verifyDashboardPassword
} from './src/services/authentication.service.js';

// Monitoring and controls
import { HealthMonitor } from './src/monitoring/health-monitor.js';
import { BotController } from './src/controls/bot.controller.js';

// API middleware
import { apiRateLimiter } from './src/api/middleware/rate-limiter.js';
import dashboardAuth from './src/api/middleware/dashboard-auth.js';
import { asyncHandler } from './src/api/middleware/authentication.js';

import errorHandler, {
  notFoundHandler
} from './src/api/middleware/error-handler.js';

// API routes
import healthRoutes from './src/api/routes/health.routes.js';
import connectorRoutes from './src/api/routes/connector.routes.js';
import marketRoutes from './src/api/routes/market.routes.js';
import analysisRoutes from './src/api/routes/analysis.routes.js';
import decisionsRoutes from './src/api/routes/decisions.routes.js';
import tradesRoutes from './src/api/routes/trades.routes.js';
import accountRoutes from './src/api/routes/account.routes.js';
import analyticsRoutes from './src/api/routes/analytics.routes.js';
import dashboardRoutes from './src/api/routes/dashboard.routes.js';
import settingsRoutes from './src/api/routes/settings.routes.js';
import authRoutes from './src/api/routes/auth.routes.js';

const APP_NAME = environment.appName;
const API_PREFIX = '/api/v1';

const SUPPORTED_INSTRUMENTS = Object.freeze([
  'EURUSD',
  'GBPUSD',
  'XAUUSD'
]);

const SUPPORTED_TIMEFRAMES = Object.freeze([
  'M5',
  'M15'
]);

const DEFAULT_SETTINGS = Object.freeze({
  mode: environment.defaultMode,
  enabled: false,
  symbols: SUPPORTED_INSTRUMENTS,
  timeframes: SUPPORTED_TIMEFRAMES
});

let httpServer = null;
let shutdownStarted = false;
let startupTimestamp = null;
let activeServices = null;

/**
 * Read explicitly configured connector heartbeat age.
 */
function getConnectorHeartbeatMaxAge() {
  const value = Number(
    process.env.CONNECTOR_HEARTBEAT_MAX_AGE_MS
  );

  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      'CONNECTOR_HEARTBEAT_MAX_AGE_MS must be explicitly configured as a positive number.'
    );
  }

  return value;
}

/**
 * Safely compare dashboard usernames.
 */
function usernameMatches(username) {
  if (
    typeof username !== 'string' ||
    typeof environment.dashboardUsername !== 'string'
  ) {
    return false;
  }

  const supplied = Buffer.from(username);
  const expected = Buffer.from(environment.dashboardUsername);

  return (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  );
}

/**
 * Read the current persisted brain settings and safety controls.
 * The system remains disabled unless explicitly enabled.
 */
async function readBrainSettings() {
  const [savedSettings, controls] = await Promise.all([
    databaseService.get(DB_PATHS.brainSettings),
    databaseService.get(DB_PATHS.controls)
  ]);

  return {
    ...DEFAULT_SETTINGS,

    ...(savedSettings && typeof savedSettings === 'object'
      ? savedSettings
      : {}),

    mode: environment.defaultMode,

    enabled:
      savedSettings?.enabled === true &&
      controls?.enabled !== false,

    paused: controls?.paused === true,
    pauseReason: controls?.pauseReason || null,
    // Missing/unknown stop state is treated as active (fail closed).
    emergencyStop: controls?.emergencyStop !== false
  };
}

/**
 * Select the most recently active connector for the selected runtime mode.
 * A connector is not considered ready merely because it is registered.
 */
async function getVerifiedConnector(heartbeatService) {
  const connectors = await connectorRepository.listConnectors();

  const candidates = (Array.isArray(connectors) ? connectors : [])
    .filter((connector) =>
      connector &&
      connector.disabled !== true &&
      String(connector.mode || '').toUpperCase() ===
        environment.defaultMode
    )
    .sort((a, b) =>
      String(b.lastHeartbeatAt || '').localeCompare(
        String(a.lastHeartbeatAt || '')
      )
    );

  for (const connector of candidates) {
    const heartbeat = await heartbeatService.inspect(
      connector.connectorId
    );

    if (
      heartbeat.online === true &&
      !['STOPPED', 'DISCONNECTED'].includes(
        String(connector.terminalStatus || '').toUpperCase()
      )
    ) {
      return {
        connector,
        heartbeat
      };
    }
  }

  return null;
}

/**
 * Read the account snapshot persisted by ConnectorService and ensure it
 * belongs to the current mode and the same registered connector.
 */
async function getVerifiedBrokerAccount(connector) {
  if (!connector?.connectorId || !connector?.accountId) {
    return null;
  }

  const account = await databaseService.get(
    paths.brokerAccount(environment.defaultMode, connector.accountId)
  ) || await databaseService.get(`${DB_PATHS.legacyBrokerAccountRoot}/${connector.connectorId}`);

  if (
    !account ||
    account.verified !== true ||
    account.connectorId !== connector.connectorId ||
    String(account.accountId) !== String(connector.accountId) ||
    String(account.mode || '').toUpperCase() !==
      environment.defaultMode
  ) {
    return null;
  }

  const expectedType =
    environment.defaultMode === 'LIVE' ? 'REAL' : 'DEMO';

  if (account.accountType !== expectedType) {
    return null;
  }

  const receivedAt = Date.parse(account.receivedAt || '');

  if (
    !Number.isFinite(receivedAt) ||
    receivedAt <= 0 ||
    receivedAt > Date.now()
  ) {
    return null;
  }

  return account;
}

/**
 * Build readiness from real system state. Risk remains NOT READY until a
 * production RiskEngine is actually constructed and connected to execution.
 * This is deliberately fail-closed; do not infer risk readiness from config.
 */
function initializeHealthMonitor({
  heartbeatService,
  settingsService
} = {}) {
  return new HealthMonitor({
    mode: environment.defaultMode,
    persist: false,

    checks: {
      firebase: async () => {
        await databaseService.get(DB_PATHS.systemStatus);
        return true;
      },

      configuredMode: async () =>
        ['PAPER', 'DEMO', 'LIVE'].includes(
          environment.defaultMode
        ),

      connector: async () => {
        if (environment.defaultMode === 'PAPER') {
          return true;
        }

        const verified = await getVerifiedConnector(
          heartbeatService
        );

        return verified
          ? {
              ok: true,
              details: {
                connectorId: verified.connector.connectorId,
                heartbeatAgeMs: verified.heartbeat.ageMs
              }
            }
          : {
              ok: false,
              details: {
                reason:
                  'NO_ENABLED_CONNECTOR_WITH_FRESH_HEARTBEAT'
              }
            };
      },

      account: async () => {
        if (environment.defaultMode === 'PAPER') {
          return true;
        }

        const verified = await getVerifiedConnector(
          heartbeatService
        );

        if (!verified) {
          return {
            ok: false,
            details: {
              reason: 'CONNECTOR_NOT_READY'
            }
          };
        }

        const account = await getVerifiedBrokerAccount(
          verified.connector
        );

        return account
          ? {
              ok: true,
              details: {
                accountId: account.accountId,
                accountType: account.accountType,
                mode: account.mode
              }
            }
          : {
              ok: false,
              details: {
                reason:
                  'VERIFIED_MODE_MATCHING_ACCOUNT_SNAPSHOT_MISSING'
              }
            };
      },

      risk: async () => {
        if (environment.defaultMode === 'PAPER') {
          return true;
        }

        const policy = loadBrokerPolicy(environment.defaultMode);

        return policy.configured
          ? true
          : {
              ok: false,
              details: {
                reason: 'RISK_POLICY_INCOMPLETE',
                missing: policy.problems
              }
            };
      },

      emergencyStop: async () => {
        const settings = await settingsService.getSettings();

        if (
          settings.emergencyStop === true ||
          settings.paused === true
        ) {
          return false;
        }

        // For broker modes, the bot must also be explicitly enabled.
        return (
          environment.defaultMode === 'PAPER' ||
          settings.enabled === true
        );
      },

      executionPermission: async () =>
        environment.defaultMode === 'PAPER' ||
        isExecutionEnabled(environment.defaultMode)
    }
  });
}

/**
 * Initializes backend services and dashboard adapters.
 */
function initializeServices() {
  const heartbeatService = new HeartbeatService({
    connectorRepository,
    maxAgeMs: getConnectorHeartbeatMaxAge(),
    database: databaseService
  });

  const authenticationService = new AuthenticationService({
    sessionSecret: environment.dashboardSessionSecret,
    sessionLifetimeMs: environment.dashboardSessionLifetimeMs,
    connectorSecret: environment.connectorApiSecret,

    dashboardCredentialVerifier: async ({
      username,
      password
    } = {}) => {
      if (!usernameMatches(username)) {
        return null;
      }

      const passwordMatches = await verifyDashboardPassword(
        password,
        environment.dashboardPasswordHash
      );

      return passwordMatches
        ? environment.dashboardUsername
        : null;
    }
  });

  const analysisService = new MarketAnalysisService({
    marketDataRepository,
    analysisRepository,
    decisionsRepository
  });

  // The PAPER analysis pipeline is wired to stored M5/M15 candles and the
  // existing strategy modules. No confidence scores, trade plans or risk
  // approvals are fabricated; incomplete evidence remains NO_CANDIDATE.

  const connectorService = new ConnectorService({
    connectorRepository,
    marketDataRepository,
    heartbeatService,
    analysisService,
    notificationService,
    supportedInstruments: SUPPORTED_INSTRUMENTS,
    supportedTimeframes: SUPPORTED_TIMEFRAMES
  });

  // -----------------------------------------------
  // Market service
  // -----------------------------------------------

  const marketService = Object.freeze({
    async listCandles({ params = {}, query = {} } = {}) {
      const limit = Number(query.limit ?? 100);

      return marketDataRepository.getCandles(
        params.symbol,
        params.timeframe,
        limit
      );
    }
  });

  // -----------------------------------------------
  // Dashboard overview service
  // -----------------------------------------------

  const dashboardService = Object.freeze({
    async getOverview() {
      const [
        systemStatus,
        controls,
        account,
        positions,
        performance,
        notifications,
        connectors,
        decisions,
        latestAnalyses
      ] = await Promise.all([
        databaseService.get(DB_PATHS.systemStatus),
        databaseService.get(DB_PATHS.controls),
        tradesRepository.getVirtualAccount(),
        tradesRepository.listPositions({ limit: 500 }),
        analyticsRepository.getPerformanceSummary(),
        databaseService.get('notifications'),
        connectorRepository.listConnectors(),

        Promise.all(
          SUPPORTED_INSTRUMENTS.map(symbol =>
            decisionsRepository.listDecisions(symbol, 500)
          )
        ),

        Promise.all(
          SUPPORTED_INSTRUMENTS.flatMap(symbol => [
            analysisRepository.getLatestAnalysis(symbol, 'M5'),
            analysisRepository.getLatestAnalysis(symbol, 'M15')
          ])
        )
      ]);

      const positionList = Array.isArray(positions)
        ? positions
        : [];

      const decisionList = decisions.flat();

      const openPositions = positionList.filter(
        item => item.status === 'OPEN'
      ).length;

      const candidateCount = decisionList.filter(
        item =>
          item.status === 'CANDIDATE' &&
          item.active === true
      ).length;

      const connectorStates = await Promise.all(
        connectors.map(async item => {
          const health = await heartbeatService.inspect(
            item.connectorId
          );

          return {
            ...item,
            online: health.online,
            heartbeatAgeMs: health.ageMs,
            status: health.online
              ? 'CONNECTED'
              : 'DISCONNECTED'
          };
        })
      );

      connectorStates.sort((a, b) =>
        String(b.lastHeartbeatAt || '').localeCompare(
          String(a.lastHeartbeatAt || '')
        )
      );

      const primaryConnector = connectorStates[0] || null;

      const notificationList = Object.values(
        notifications || {}
      )
        .filter(
          item => item && typeof item === 'object'
        )
        .sort((a, b) =>
          String(
            b.createdAt || b.timestamp || ''
          ).localeCompare(
            String(a.createdAt || a.timestamp || '')
          )
        )
        .slice(0, 50);

      const analysisTimes = latestAnalyses
        .filter(Boolean)
        .map(item => item.evaluatedAt)
        .filter(Boolean)
        .sort();

      const lastAnalysisAt =
        analysisTimes.at(-1) || null;

      const backendStatus =
        systemStatus?.status || 'RUNNING';

      const connectorStatus =
        primaryConnector?.status || 'UNKNOWN';

      return {
        mode: environment.defaultMode,
        status: backendStatus,

        system: {
          status: backendStatus,
          mode: environment.defaultMode,
          lastAnalysisAt
        },

        systemStatus: systemStatus || null,

        connector: primaryConnector
          ? {
              status: connectorStatus,
              connectorId: primaryConnector.connectorId,
              version: primaryConnector.version || null,
              terminalStatus:
                primaryConnector.terminalStatus || null,
              lastHeartbeatAt:
                primaryConnector.lastHeartbeatAt || null,
              heartbeatAgeMs:
                primaryConnector.heartbeatAgeMs,
              online: primaryConnector.online
            }
          : {
              status: 'UNKNOWN',
              connectorId: null,
              online: false,
              lastHeartbeatAt: null
            },

        connectors: connectorStates,
        connectorStatus,

        metrics: {
          candidates: candidateCount,
          openPositions,
          totalDecisions: decisionList.length
        },

        candidateCount,
        openPositions,
        lastAnalysisAt,

        controls: {
          enabled: controls?.enabled === true,
          paused: controls?.paused === true,
          pauseReason: controls?.pauseReason || null,
          emergencyStop:
            controls?.emergencyStop === true
        },

        account: account || null,

        positions: {
          total: positionList.length,
          open: openPositions,
          closed: positionList.filter(
            item => item.status === 'CLOSED'
          ).length
        },

        performance: performance || null,
        recentActivity: notificationList,
        notifications: notificationList,
        timestamp: new Date().toISOString()
      };
    }
  });

  // -----------------------------------------------
  // Descriptive market analysis service
  // -----------------------------------------------

  const analysisApiService = Object.freeze({
    async getSymbolAnalysis({ params = {}, query = {} } = {}) {
      return analysisService.getSymbolAnalysis({
        params,
        query
      });
    }
  });

  // -----------------------------------------------
  // Virtual account service
  // -----------------------------------------------

  const accountService = Object.freeze({
    async getVirtualAccount() {
      if (environment.defaultMode === 'PAPER') {
        const account = await tradesRepository.getVirtualAccount();
        return account || {
          mode: 'PAPER',
          initialized: false,
          balance: null,
          equity: null,
          realizedPnl: null,
          unrealizedPnl: null
        };
      }

      // Broker account snapshots continue to be collected by ConnectorService
      // and persisted at broker_accounts/{connectorId}. Re-read that existing
      // record here rather than creating a parallel account database path.
      const verified = await getVerifiedConnector(heartbeatService);
      if (!verified) {
        return {
          mode: environment.defaultMode,
          initialized: false,
          verified: false,
          reason: 'CONNECTOR_NOT_READY'
        };
      }

      const snapshot = await getVerifiedBrokerAccount(verified.connector);
      if (!snapshot) {
        return {
          mode: environment.defaultMode,
          connectorId: verified.connector.connectorId,
          accountId: verified.connector.accountId || null,
          initialized: false,
          verified: false,
          reason: 'VERIFIED_BROKER_ACCOUNT_SNAPSHOT_MISSING_OR_STALE'
        };
      }

      const brokerAccountManager = new AccountManager({
        mode: environment.defaultMode
      });
      return brokerAccountManager.acceptBrokerSnapshot(snapshot, {
        expectedConnectorId: verified.connector.connectorId,
        registeredConnectorId: verified.connector.connectorId,
        expectedAccountId: verified.connector.accountId,
        mode: environment.defaultMode
      });
    }
  });

  // -----------------------------------------------
  // Decisions service
  // -----------------------------------------------

  const decisionsService = Object.freeze({
    async getPendingDecisions({
      connectorId,
      symbol = null,
      limit = 50
    } = {}) {
      const symbols = symbol
        ? [String(symbol).toUpperCase()]
        : SUPPORTED_INSTRUMENTS;

      if (
        symbols.some(
          item => !SUPPORTED_INSTRUMENTS.includes(item)
        )
      ) {
        throw Object.assign(
          new Error('Unsupported decision symbol.'),
          {
            status: 400,
            code: 'UNSUPPORTED_SYMBOL'
          }
        );
      }

      return decisionsRepository.listPendingDecisions({
        symbols,
        connectorId,
        limit
      });
    },

    async acknowledgeDecision({
      connectorId,
      symbol,
      decisionId,
      status = 'RECEIVED'
    } = {}) {
      if (
        !SUPPORTED_INSTRUMENTS.includes(
          String(symbol || '').toUpperCase()
        )
      ) {
        throw Object.assign(
          new Error('Unsupported decision symbol.'),
          {
            status: 400,
            code: 'UNSUPPORTED_SYMBOL'
          }
        );
      }

      return decisionsRepository.acknowledgeDecision({
        connectorId,
        symbol,
        decisionId,
        status
      });
    },

    async listDecisions({ query = {} } = {}) {
      const limit = Math.min(
        Math.max(Number(query.limit) || 100, 1),
        500
      );

      const requestedSymbol = query.symbol
        ? String(query.symbol).toUpperCase()
        : null;

      const symbols = requestedSymbol
        ? [requestedSymbol]
        : SUPPORTED_INSTRUMENTS;

      const results = await Promise.all(
        symbols.map(symbol =>
          decisionsRepository.listDecisions(
            symbol,
            limit
          )
        )
      );

      return results
        .flat()
        .sort((a, b) =>
          String(b.recordedAt || '').localeCompare(
            String(a.recordedAt || '')
          )
        )
        .slice(0, limit);
    }
  });

  // -----------------------------------------------
  // Virtual trades service
  // -----------------------------------------------

  const tradesService = Object.freeze({
    async listTrades({ query = {} } = {}) {
      const limit = Math.min(
        Math.max(Number(query.limit) || 200, 1),
        500
      );

      const status = query.status
        ? String(query.status).toUpperCase()
        : undefined;

      if (
        status &&
        !['OPEN', 'CLOSED'].includes(status)
      ) {
        throw new Error(
          'Invalid virtual position status.'
        );
      }

      return tradesRepository.listPositions({
        status,
        limit
      });
    }
  });

  // -----------------------------------------------
  // Analytics service
  // -----------------------------------------------

  const analyticsService = Object.freeze({
    async getAnalytics({ query = {} } = {}) {
      const requestedSymbol =
        query.symbol && query.symbol !== 'all'
          ? String(query.symbol).toUpperCase()
          : null;

      const period = String(
        query.period || '30d'
      ).toLowerCase();

      const periodDays = ({
        '7d': 7,
        '30d': 30,
        '90d': 90
      })[period] || 30;

      const cutoff =
        Date.now() - periodDays * 24 * 60 * 60 * 1000;

      const allPositions =
        await tradesRepository.listPositions({
          limit: 5000
        });

      const completed = allPositions
        .filter(item => {
          if (
            !['CLOSED', 'COMPLETED'].includes(item.status)
          ) {
            return false;
          }

          if (
            requestedSymbol &&
            String(item.symbol).toUpperCase() !==
              requestedSymbol
          ) {
            return false;
          }

          const at = Date.parse(
            item.closedAt ||
            item.updatedAt ||
            item.createdAt ||
            ''
          );

          return Number.isFinite(at) && at >= cutoff;
        })
        .sort((a, b) =>
          Date.parse(
            a.closedAt || a.updatedAt || a.createdAt
          ) -
          Date.parse(
            b.closedAt || b.updatedAt || b.createdAt
          )
        );

      const pnls = completed.map(
        item => Number(item.realizedPnl ?? item.pnl ?? 0)
      );

      const wins = pnls.filter(value => value > 0);
      const losses = pnls.filter(value => value < 0);

      const sum = values =>
        values.reduce(
          (total, value) => total + value,
          0
        );

      const netPnl = sum(pnls);
      const grossProfit = sum(wins);
      const grossLoss = Math.abs(sum(losses));

      const summary = {
        mode: 'PAPER',
        totalTrades: completed.length,
        completedTrades: completed.length,
        wins: wins.length,
        losses: losses.length,

        winRate: completed.length
          ? wins.length / completed.length * 100
          : null,

        netPnl,
        realizedPnl: netPnl,

        averagePnl: completed.length
          ? netPnl / completed.length
          : null,

        profitFactor:
          grossLoss > 0
            ? grossProfit / grossLoss
            : grossProfit > 0
              ? null
              : 0,

        maxDrawdownPercent: null,
        currency: 'USD'
      };

      let runningPnl = 0;

      const equityCurve = completed.map(item => {
        runningPnl += Number(
          item.realizedPnl ?? item.pnl ?? 0
        );

        return {
          time:
            item.closedAt ||
            item.updatedAt ||
            item.createdAt,
          value: runningPnl
        };
      });

      const symbols = requestedSymbol
        ? [requestedSymbol]
        : SUPPORTED_INSTRUMENTS;

      const bySymbol = symbols.map(symbol => {
        const rows = completed.filter(
          item =>
            String(item.symbol).toUpperCase() === symbol
        );

        const values = rows.map(
          item => Number(item.realizedPnl ?? item.pnl ?? 0)
        );

        const symbolWins = values.filter(
          value => value > 0
        ).length;

        return {
          symbol,
          trades: rows.length,
          netPnl: sum(values),

          winRate: rows.length
            ? symbolWins / rows.length * 100
            : null
        };
      });

      return {
        mode: 'PAPER',
        period,
        summary,
        equityCurve,
        series: equityCurve,
        bySymbol,
        symbolBreakdown: bySymbol,
        aggregate: null,
        timestamp: new Date().toISOString()
      };
    }
  });

  // -----------------------------------------------
  // Settings service
  // -----------------------------------------------

  const settingsService = Object.freeze({
    async getSettings() {
      return readBrainSettings();
    },

    async updateSettings({ body = {} } = {}) {
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body)
      ) {
        throw new TypeError(
          'Settings payload must be an object.'
        );
      }

      const allowedKeys = new Set(['enabled']);

      for (const key of Object.keys(body)) {
        if (!allowedKeys.has(key)) {
          throw new Error(
            `Setting "${key}" cannot be changed through this endpoint.`
          );
        }
      }

      if (
        Object.hasOwn(body, 'enabled') &&
        typeof body.enabled !== 'boolean'
      ) {
        throw new TypeError(
          'enabled must be a boolean.'
        );
      }

      if (Object.hasOwn(body, 'enabled')) {
        await databaseService.update(
          DB_PATHS.brainSettings,
          {
            enabled: body.enabled,
            mode: environment.defaultMode,
            updatedAt: new Date().toISOString()
          }
        );
      }

      // An emergency stop leaves controls.enabled=false. Re-enable it here,
      // but only after the stop has been explicitly cleared.
      if (body.enabled === true) {
        await databaseService.transaction(DB_PATHS.controls, current =>
          current?.emergencyStop === false
            ? { ...current, enabled: true, updatedAt: new Date().toISOString() }
            : current
        );
      }

      return readBrainSettings();
    }
  });

  // -----------------------------------------------
  // Health and control services
  // -----------------------------------------------

  const healthMonitor = initializeHealthMonitor({
    heartbeatService,
    settingsService
  });

  let brainEngine = null;
  let paperAccountManager = null;
  let paperCommandManager = null;
  if (environment.defaultMode === 'PAPER') {
    const timeframeManager = new TimeframeManager({
      minimumCandles: { M5: 60, M15: 60 },
      maxCompletedBarsOld: PAPER_CONFIG.freshness.maxCompletedBarsOld,
      marketDataRepository
    });

    const analyseFeatures = async ({ timeframe, candles, latestCandle }) => {
      const closes = candles.map(item => Number(item.close));
      const ema20 = calculateEMA(closes, 20);
      const ema50 = calculateEMA(closes, 50);
      const rsi14 = calculateRSI(closes, 14, 'WILDER');
      const macd = calculateMACD(closes, 12, 26, 9);
      const atr14 = calculateATR(candles, 14);
      const adx14 = calculateADX(candles, 14);
      if (![ema20, ema50, rsi14, macd.histogram, atr14, adx14?.adx].every(Number.isFinite)) {
        return { status: 'NO_CANDIDATE', reason: 'INDICATOR_HISTORY_INCOMPLETE', timeframe };
      }
      const close = Number(latestCandle.close);
      const trendDirection = ema20 > ema50 && close > ema20 ? 'UPTREND' : ema20 < ema50 && close < ema20 ? 'DOWNTREND' : 'RANGE';
      const momentumDirection = macd.histogram > 0 && rsi14 > 50 ? 'POSITIVE' : macd.histogram < 0 && rsi14 < 50 ? 'NEGATIVE' : 'NEUTRAL';
      return {
        status: 'READY', timeframe,
        trend: { direction: trendDirection, strength: adx14.adx, fastAverage: ema20, slowAverage: ema50 },
        momentum: { direction: momentumDirection, rsi14, macdHistogram: macd.histogram },
        indicators: { ema20, ema50, rsi14, macd, atr14, adx14 },
        priceAction: { candleDirection: close > Number(latestCandle.open) ? 'BULLISH' : close < Number(latestCandle.open) ? 'BEARISH' : 'NEUTRAL', patterns: [] },
        candles: { latest: latestCandle, count: candles.length },
        sourceCandleId: latestCandle.candleId || latestCandle.id || null,
        sourceTimestamp: latestCandle.closeTime || latestCandle.timestamp,
        evaluatedAt: new Date().toISOString()
      };
    };

    const registry = new StrategyRegistry()
      .register('TREND', new TrendStrategy())
      .register('BREAKOUT', new BreakoutStrategy())
      .register('PRICE_ACTION', new PriceActionStrategy())
      .register('REVERSAL', new ReversalStrategy());
    const strategyManager = new StrategyManager({ registry, mode: 'PAPER' });
    const confidenceEngine = new ConfidenceEngine({ weights: PAPER_CONFIG.confidence.weights, requiredComponents: Object.keys(PAPER_CONFIG.confidence.weights), mode: 'PAPER' });
    const decisionEngine = new DecisionEngine({ confidenceEngine, decisionConfig: { thresholds: PAPER_CONFIG.confidence.thresholds, configVersion: PAPER_CONFIG.version }, mode: 'PAPER' });
    const decisionCoordinator = new DecisionCoordinator({ decisionsRepository, configVersion: PAPER_CONFIG.version, minimumRewardRisk: PAPER_CONFIG.risk.minimumRewardRisk, mode: 'PAPER' });
    brainEngine = new BrainEngine({
      state: new BrainState(), timeframeManager,
      m5Engine: new M5Engine({ analyser: args => analyseFeatures({ ...args, timeframe: 'M5' }), timeframeManager }),
      m15Engine: new M15Engine({ analyser: args => analyseFeatures({ ...args, timeframe: 'M15' }), timeframeManager }),
      strategyManager, decisionEngine, decisionCoordinator,
      riskEngine: (() => {
        paperAccountManager = new AccountManager({ repository: tradesRepository, mode: 'PAPER' });
        paperCommandManager = new CommandManager({ repository: connectorRepository, mode: 'PAPER' });
        const safetyGuard = new SafetyGuard({
          mode: 'PAPER',
          controlsProvider: async ({ context }) => context.controls || await databaseService.get(DB_PATHS.controls),
          readinessCheck: async () => (await healthMonitor.checkReadiness()).ready === true,
          freshnessCheck: async ({ marketData }) => Boolean(marketData?.M5?.length && marketData?.M15?.length),
          duplicateCheck: async () => false,
          settingsValidator: async () => (await settingsService.getSettings())?.mode === 'PAPER',
          accountBindingCheck: async ({ account }) => account?.mode === 'PAPER' && account?.accountId === 'virtual' && account?.virtual === true,
          connectorHealthCheck: async () => true,
          emergencyStopProvider: async ({ context }) => (context.controls || await databaseService.get(DB_PATHS.controls))?.emergencyStop === false
        });
        const exposureManager = new ExposureManager({ mode: 'PAPER' });
        const riskEngine = new RiskEngine({
          mode: 'PAPER', safetyGuard,
          lotSizeManager: new LotSizeManager({ mode: 'PAPER', riskFraction: PAPER_CONFIG.risk.riskPerPosition, maxRiskFraction: PAPER_CONFIG.risk.maxRiskPerInstrument }),
          drawdownManager: new DrawdownManager({ mode: 'PAPER', maximumDailyLossFraction: PAPER_CONFIG.risk.maxDailyDrawdown }),
          positionLimits: new PositionLimits({ mode: 'PAPER', maxOpenPositions: PAPER_CONFIG.risk.maxOpenPositions, maxPerSymbol: 1 }),
          stopLossManager: new StopLossManager({ maximumStopDistanceByInstrument: PAPER_CONFIG.risk.maximumStopDistanceByInstrument }),
          exposureManager,
          maxAggregateRisk: PAPER_CONFIG.risk.maxAggregateOpenRisk,
          maxInstrumentRisk: PAPER_CONFIG.risk.maxRiskPerInstrument,
          maxTotalMargin: PAPER_CONFIG.risk.maxTotalMarginUsage,
          maxInstrumentMargin: PAPER_CONFIG.risk.maxInstrumentMarginUsage
        });
        // Expose durable command/account services for the execution workflow; commands
        // remain PAPER simulation-only and require explicit risk approval.
        return riskEngine;
      })(),
      accountProvider: async () => {
        const account = await paperAccountManager.initialize();
        assertValidAccount(account, { mode: 'PAPER' });
        return { ...account, dailyStartingEquity: account.dailyStartingEquity ?? account.initialBalance, dailyRealizedPnl: account.dailyRealizedPnl ?? account.realizedPnl, dailyUnrealizedPnl: account.dailyUnrealizedPnl ?? account.unrealizedPnl };
      },
      settingsProvider: settingsService, healthMonitor,
      positionsProvider: () => tradesRepository.listPositions({ limit: 500 }),
      controlsProvider: () => databaseService.get(DB_PATHS.controls),
      mode: 'PAPER', modeReadinessProvider: getModeReadiness
    });
    analysisService.brain = brainEngine;
  }

  if (environment.defaultMode !== 'PAPER') {
    const brokerTrading = new BrokerTradingService({
      mode: environment.defaultMode,
      policy: loadBrokerPolicy(environment.defaultMode),
      database: databaseService,
      marketDataRepository,
      decisionsRepository,
      getConnector: async () =>
        (await getVerifiedConnector(heartbeatService))?.connector || null,
      getSettings: readBrainSettings,
      executionEnabled: () => isExecutionEnabled(environment.defaultMode)
    });

    analysisService.brain = brokerTrading;
    connectorService.brokerExecution = brokerTrading;
  }

  const botController = new BotController({
    readinessCheck: async () => {
      const result = await healthMonitor.checkReadiness();
      // A pause fails the emergency-stop gate, so resume must ignore that one
      // gate. BotController.resume() checks the emergency stop itself.
      return result.reasons.every(
        reason => reason === 'EMERGENCYSTOP_NOT_READY'
      );
    }
  });

  return Object.freeze({
    connector: connectorService,
    authentication: authenticationService,
    market: marketService,
    heartbeat: heartbeatService,

    dashboard: dashboardService,
    analysis: analysisApiService,
    account: accountService,
    decisions: decisionsService,
    trades: tradesService,
    analytics: analyticsService,
    settings: settingsService,
    commandManager: paperCommandManager,

    healthMonitor,
    brain: brainEngine,
    botController
  });
}

/**
 * Creates the Express application.
 */
export function createApp({ services = activeServices } = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.locals.services = services || {};

  app.locals.dashboardSessionLifetimeMs =
    environment.dashboardSessionLifetimeMs;

  // Request correlation ID.
  app.use((req, res, next) => {
    const suppliedId = req.headers['x-request-id'];

    req.id =
      typeof suppliedId === 'string' &&
      suppliedId.length <= 128
        ? suppliedId
        : randomUUID();

    res.setHeader('X-Request-ID', req.id);
    next();
  });

  // Security headers.
  app.use(helmet());

  // CORS.
  app.use(cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      if (environment.allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(
        new Error('Origin is not allowed by CORS.')
      );
    },

    credentials: true,

    methods: [
      'GET',
      'POST',
      'PATCH',
      'PUT',
      'DELETE',
      'OPTIONS'
    ],

    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-ID',
      'X-Connector-ID',
      'X-Connector-Secret'
    ],

    exposedHeaders: ['X-Request-ID']
  }));

  app.use(compression());

  app.use(express.json({
    limit: '1mb',
    strict: true
  }));

  app.use(express.urlencoded({
    extended: false,
    limit: '1mb'
  }));

  app.use(cookieParser());

  app.use(API_PREFIX, apiRateLimiter);

  // Root service information.
  app.get(
    '/',
    asyncHandler(async (req, res) => {
      const readiness =
        await app.locals.services.healthMonitor
          .checkReadiness();

      res.status(200).json({
        success: true,
        application: APP_NAME,
        service: 'TRADING_BRAIN',
        mode: environment.defaultMode,

        readiness: readiness.ready
          ? `${environment.defaultMode}_READY`
          : `${environment.defaultMode}_NOT_READY`,

        readinessDetails: readiness,
        status: 'RUNNING',
        message: 'TRADING_BRAIN backend is online.',
        requestId: req.id
      });
    })
  );

  // Railway health check.
  app.get(
    '/health',
    asyncHandler(async (req, res) => {
      const readiness =
        await app.locals.services.healthMonitor
          .checkReadiness();

      const brokerMode = ['DEMO', 'LIVE'].includes(
        environment.defaultMode
      );

      const executionAvailable =
        brokerMode &&
        readiness.ready === true &&
        isExecutionEnabled(environment.defaultMode);

      res.status(200).json({
        success: true,
        status: 'RUNNING',
        processHealthy: true,
        mode: environment.defaultMode,

        readiness: readiness.ready
          ? `${environment.defaultMode}_READY`
          : `${environment.defaultMode}_NOT_READY`,

        readinessDetails: readiness,
        executionAvailable,

        uptimeSeconds: startupTimestamp
          ? Math.floor(
              (Date.now() - startupTimestamp) / 1000
            )
          : 0,

        timestamp: new Date().toISOString(),
        requestId: req.id
      });
    })
  );

  // Authentication routes.
  app.use(`${API_PREFIX}/auth`, authRoutes);

  // Existing API routes.
  app.use(`${API_PREFIX}/health`, healthRoutes);
  app.use(`${API_PREFIX}/connector`, connectorRoutes);
  app.use(`${API_PREFIX}/market`, marketRoutes);
  app.use(`${API_PREFIX}/analysis`, analysisRoutes);
  app.use(`${API_PREFIX}/decisions`, decisionsRoutes);
  app.use(`${API_PREFIX}/trades`, tradesRoutes);
  app.use(`${API_PREFIX}/account`, accountRoutes);
  app.use(`${API_PREFIX}/analytics`, analyticsRoutes);
  app.use(`${API_PREFIX}/dashboard`, dashboardRoutes);
  app.use(`${API_PREFIX}/settings`, settingsRoutes);

  // -----------------------------------------------
  // Dashboard control endpoints
  // -----------------------------------------------

  app.post(
    `${API_PREFIX}/controls/pause`,
    dashboardAuth,
    asyncHandler(async (req, res) => {
      const reason = req.body?.reason;

      if (
        typeof reason !== 'string' ||
        !reason.trim()
      ) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_PAUSE_REASON',
            message: 'A pause reason is required.'
          },
          requestId: req.id
        });
      }

      const data = await req.app.locals.services
        .botController.pause(reason.trim());

      return res.status(200).json({
        success: true,
        data,
        requestId: req.id
      });
    })
  );

  app.post(
    `${API_PREFIX}/controls/resume`,
    dashboardAuth,
    asyncHandler(async (req, res) => {
      const data = await req.app.locals.services
        .botController.resume('dashboard');

      return res.status(200).json({
        success: true,
        data,
        requestId: req.id
      });
    })
  );

  app.post(
    `${API_PREFIX}/controls/stop`,
    dashboardAuth,
    asyncHandler(async (req, res) => {
      const reason = req.body?.reason;

      if (
        typeof reason !== 'string' ||
        !reason.trim()
      ) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_STOP_REASON',
            message: 'A stop reason is required.'
          },
          requestId: req.id
        });
      }

      const data = await req.app.locals.services
        .botController.stop(
          reason.trim(),
          'dashboard'
        );

      return res.status(200).json({
        success: true,
        data,
        requestId: req.id
      });
    })
  );

  app.post(
    `${API_PREFIX}/controls/clear-stop`,
    dashboardAuth,
    asyncHandler(async (req, res) => {
      const data = await req.app.locals.services.botController.clearStop('dashboard');
      return res.status(200).json({ success: true, data, requestId: req.id });
    })
  );

  // Unknown endpoint handler.
  app.use(notFoundHandler);

  // Central error handler.
  app.use(errorHandler);

  return app;
}

/**
 * Verifies Firebase initialization and database connectivity.
 */
async function verifyDatabaseConnection() {
  initializeFirebase();

  await databaseService.get(DB_PATHS.systemStatus);

  console.log(
    '[TRADING_BRAIN] Firebase Admin initialized.'
  );

  console.log(
    '[TRADING_BRAIN] Realtime Database connection verified.'
  );
}

/**
 * Persists backend startup status.
 */
async function recordStartup() {
  const startedAt = new Date().toISOString();

  await databaseService.set(DB_PATHS.systemStatus, {
    application: APP_NAME,
    status: 'RUNNING',
    mode: environment.defaultMode,

    readiness:
      environment.defaultMode === 'PAPER'
        ? 'PAPER_MODE_SELECTED'
        : `${environment.defaultMode}_NOT_READY_UNTIL_RUNTIME_CHECKS_PASS`,

    startedAt,
    environment: environment.nodeEnv,
    host: environment.host,
    port: environment.port
  });
}

/**
 * Starts the backend.
 */
export async function startServer() {
  if (httpServer) {
    return httpServer;
  }

  console.log('===============================================');
  console.log('          TRADING_BRAIN STARTING');
  console.log('===============================================');

  console.log(
    `[TRADING_BRAIN] Environment: ${environment.nodeEnv}`
  );

  console.log(
    `[TRADING_BRAIN] Mode: ${environment.defaultMode}`
  );

  try {
    // Step 1: Firebase.
    await verifyDatabaseConnection();

    // Step 2: Initialize services.
    activeServices = initializeServices();

    console.log(
      '[TRADING_BRAIN] Connector repository initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Market-data repository initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Decision repository initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Virtual trades repository initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Analytics repository initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Authentication service initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Dashboard services initialized.'
    );

    console.log(
      '[TRADING_BRAIN] Dashboard control endpoints initialized.'
    );

    // Step 3: Persist startup status.
    await recordStartup();

    // Step 4: Create application.
    const app = createApp({
      services: activeServices
    });

    // Step 5: Start HTTP server.
    httpServer = await new Promise(
      (resolveServer, rejectServer) => {
        const server = app.listen(
          environment.port,
          environment.host,
          () => resolveServer(server)
        );

        server.once('error', rejectServer);
      }
    );

    startupTimestamp = Date.now();

    // Step 6: Startup confirmation.
    console.log('');

    console.log('===============================================');
    console.log('  BOT HAS SUCCESSFULLY STARTED');
    console.log('===============================================');

    console.log(
      `[TRADING_BRAIN] Application: ${APP_NAME}`
    );

    console.log(
      `[TRADING_BRAIN] Mode: ${environment.defaultMode}`
    );

    const startupReadiness =
      await activeServices.healthMonitor.checkReadiness();

    // The server reaches this point only after Firebase verification and a
    // successful HTTP listener startup. Keep process readiness separate from
    // stricter trading gates so READY never implies permission to trade.
    console.log('[TRADING_BRAIN] Readiness: READY');
    console.log(
      `[TRADING_BRAIN] Trading Readiness: ${startupReadiness.ready ? 'READY' : 'NOT_READY'}`
    );

    if (!startupReadiness.ready) {
      console.warn(
        `[TRADING_BRAIN] Execution remains blocked: ${
          startupReadiness.reasons.join(', ') ||
          'READINESS_CHECKS_FAILED'
        }`
      );
    }

    console.log(
      `[TRADING_BRAIN] Host: ${environment.host}`
    );

    console.log(
      `[TRADING_BRAIN] Port: ${environment.port}`
    );

    console.log(
      `[TRADING_BRAIN] API: ${API_PREFIX}`
    );

    console.log(
      '[TRADING_BRAIN] Health: /health'
    );

    console.log(
      '[TRADING_BRAIN] Dashboard authentication: INITIALIZED'
    );

    console.log(
      '[TRADING_BRAIN] Dashboard services: INITIALIZED'
    );

    console.log(
      '[TRADING_BRAIN] Connector: INITIALIZED'
    );

    console.log(
      `[TRADING_BRAIN] Started: ${new Date().toISOString()}`
    );

    console.log('===============================================');
    console.log('');

    return httpServer;

  } catch (error) {
    httpServer = null;
    activeServices = null;

    console.error('');

    console.error('===============================================');
    console.error('  TRADING_BRAIN STARTUP FAILED');
    console.error('===============================================');

    console.error(
      `[TRADING_BRAIN] ${error.message}`
    );

    console.error('===============================================');

    throw error;
  }
}

/**
 * Gracefully shuts down the HTTP server.
 */
export async function stopServer(signal = 'MANUAL') {
  if (shutdownStarted) {
    return;
  }

  shutdownStarted = true;

  console.log(
    `[TRADING_BRAIN] Shutdown requested: ${signal}`
  );

  try {
    // Stop accepting requests and close active HTTP connections before marking shutdown.
    if (httpServer) {
      await new Promise((resolveClose, rejectClose) => {
        httpServer.close(error => {
          if (error) {
            rejectClose(error);
          } else {
            resolveClose();
          }
        });
      });

      httpServer = null;
    }

    await databaseService.set(DB_PATHS.systemStatus, {
      application: APP_NAME,
      status: 'STOPPED',
      mode: environment.defaultMode,
      stoppedAt: new Date().toISOString(),
      signal
    });

    activeServices = null;
    startupTimestamp = null;

    console.log(
      '[TRADING_BRAIN] Backend shut down successfully.'
    );

  } catch (error) {
    console.error(
      '[TRADING_BRAIN] Shutdown error:',
      error.message
    );

    process.exitCode = 1;
  }
}

// Start automatically when executed directly by Node.js.
const isMainModule =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer().catch(() => {
    process.exitCode = 1;
  });

  process.once('SIGTERM', () => {
    stopServer('SIGTERM');
  });

  process.once('SIGINT', () => {
    stopServer('SIGINT');
  });
}

export default createApp;

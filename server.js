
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
import { environment } from './src/config/environment.js';

// Firebase and database
import { initializeFirebase } from './src/database/firebase.js';
import { databaseService } from './src/database/database.service.js';
import { DB_PATHS } from './src/database/database.schema.js';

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
import { notificationService } from './src/services/notification.service.js';
import AuthenticationService, {
  verifyDashboardPassword
} from './src/services/authentication.service.js';

// Monitoring and controls
import { HealthMonitor } from './src/monitoring/health-monitor.js';
import { BotController } from './src/controls/bot.controller.js';

// PAPER brain components (all execution remains virtual and fail-closed).
import { PAPER_CONFIG, BRAIN_CONFIG, validateBrainConfig } from './src/config/brain.config.js';
import { BrainState } from './src/brain/brain.state.js';
import { BrainEngine } from './src/brain/brain.engine.js';
import { ConfidenceEngine } from './src/brain/confidence.engine.js';
import { DecisionEngine } from './src/brain/decision.engine.js';
import { DecisionCoordinator } from './src/brain/decision.coordinator.js';
import { StrategyManager } from './src/brain/strategy.manager.js';
import { StrategyRegistry } from './src/strategies/strategy.registry.js';
import { TrendStrategy } from './src/strategies/trend.strategy.js';
import { BreakoutStrategy } from './src/strategies/breakout.strategy.js';
import { PriceActionStrategy } from './src/strategies/price-action.strategy.js';
import { ReversalStrategy } from './src/strategies/reversal.strategy.js';
import { TimeframeManager } from './src/timeframes/timeframe.manager.js';
import { M5Engine } from './src/timeframes/m5.engine.js';
import { M15Engine } from './src/timeframes/m15.engine.js';
import { calculateEMA } from './src/indicators/ema.js';
import { RiskEngine } from './src/risk/risk.engine.js';
import { LotSizeManager } from './src/risk/lot-size.manager.js';
import { DrawdownManager } from './src/risk/drawdown.manager.js';
import { PositionLimits } from './src/risk/position.limits.js';
import { StopLossManager } from './src/risk/stop-loss.manager.js';
import { SafetyGuard } from './src/risk/safety.guard.js';
import { PaperTradingEngine } from './src/simulation/paper-trading.engine.js';
import { PositionManager } from './src/simulation/position.manager.js';
import { SimulatedExecution } from './src/simulation/simulated-execution.js';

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
  mode: 'PAPER',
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
    mode: 'PAPER',
    enabled:
      savedSettings?.enabled === true &&
      controls?.enabled !== false,
    paused: controls?.paused === true,
    pauseReason: controls?.pauseReason || null,
    emergencyStop: controls?.emergencyStop === true
  };
}

/**
 * Initializes readiness checks.
 */
function initializeHealthMonitor() {
  return new HealthMonitor({
    checks: {
      firebase: async () => {
        await databaseService.get(DB_PATHS.systemStatus);
        return true;
      },

      paperMode: async () => {
        return environment.defaultMode === 'PAPER';
      }
    }
  });
}

/**
 * Initializes backend services and dashboard adapters.
 */
function initializeServices() {
  validateBrainConfig(PAPER_CONFIG);
  const healthMonitor = initializeHealthMonitor();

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

  const settingsProvider = { getSettings: readBrainSettings };
  const timeframeManager = new TimeframeManager({
    timeframes: BRAIN_CONFIG.timeframes,
    minimumCandles: { M5: 60, M15: 60 },
    marketDataRepository
  });

  // These feature adapters calculate descriptive values only. They do not
  // manufacture component confidence scores, price-action signals or trade plans.
  const analyseFeatures = async ({ candles }) => {
    const closes = candles.map(c => Number(c.close));
    const fast = calculateEMA(closes, 20);
    const slow = calculateEMA(closes, 50);
    const latest = closes.at(-1);
    const previous = closes.at(-2);
    let direction = 'NEUTRAL';
    if (fast > slow && latest > fast) direction = 'UPTREND';
    else if (fast < slow && latest < fast) direction = 'DOWNTREND';
    return {
      trend: { direction, strength: slow > 0 ? Math.abs(fast - slow) / slow : null },
      momentum: { direction: latest > previous ? 'POSITIVE' : latest < previous ? 'NEGATIVE' : 'NEUTRAL' },
      structure: { direction: 'UNCLEAR' },
      breakout: null,
      priceAction: { patterns: [] },
      candles: { patterns: [] },
      volatility: null,
      source: 'COMPLETED_CANDLES',
      confidenceScores: null
    };
  };
  const m5Engine = new M5Engine({ analyser: analyseFeatures, timeframeManager });
  const m15Engine = new M15Engine({ analyser: analyseFeatures, timeframeManager });
  const registry = new StrategyRegistry();
  registry.register('TREND', new TrendStrategy());
  registry.register('BREAKOUT', new BreakoutStrategy());
  registry.register('PRICE_ACTION', new PriceActionStrategy());
  registry.register('REVERSAL', new ReversalStrategy());
  const strategyManager = new StrategyManager({ registry });
  const confidenceEngine = new ConfidenceEngine({
    weights: PAPER_CONFIG.confidence.weights,
    calculationVersion: PAPER_CONFIG.version
  });
  const decisionEngine = new DecisionEngine({
    confidenceEngine,
    decisionConfig: {
      configVersion: PAPER_CONFIG.version,
      thresholds: PAPER_CONFIG.confidence.thresholds
    }
  });
  const decisionCoordinator = new DecisionCoordinator({
    decisionsRepository,
    configVersion: PAPER_CONFIG.version,
    minimumRewardRisk: PAPER_CONFIG.risk.minimumRewardRisk
  });
  const safetyGuard = new SafetyGuard({
    mode: 'PAPER',
    controlsProvider: readBrainSettings,
    readinessCheck: async () => (await healthMonitor.checkReadiness()).ready === true,
    freshnessCheck: async ({ candidate }) => Boolean(candidate?.symbol),
    duplicateCheck: async () => false,
    settingsValidator: async () => (await readBrainSettings()).mode === 'PAPER'
  });
  const drawdownManager = new DrawdownManager({
    maximumDrawdownFraction: null,
    maximumDailyLossFraction: PAPER_CONFIG.risk.maxDailyDrawdown,
    pause: async reason => databaseService.update(DB_PATHS.controls, {
      paused: true, pauseReason: reason, updatedAt: new Date().toISOString()
    })
  });
  const riskEngine = new RiskEngine({
    mode: 'PAPER', safetyGuard,
    lotSizeManager: new LotSizeManager({ riskFraction: PAPER_CONFIG.risk.riskPerPosition }),
    drawdownManager,
    positionLimits: new PositionLimits({ maxOpenPositions: PAPER_CONFIG.risk.maxOpenPositions, maxPerSymbol: PAPER_CONFIG.risk.maxOpenPositions }),
    stopLossManager: new StopLossManager(),
    maxAggregateRisk: PAPER_CONFIG.risk.maxAggregateOpenRisk,
    maxInstrumentRisk: PAPER_CONFIG.risk.maxRiskPerInstrument,
    maxTotalMargin: PAPER_CONFIG.risk.maxTotalMarginUsage,
    maxInstrumentMargin: PAPER_CONFIG.risk.maxInstrumentMarginUsage
  });
  const execution = new SimulatedExecution({
    spreadModel: ({ context }) => {
      const instrument = context.instrument || {};
      if (context.symbol === 'XAUUSD' && Number.isFinite(instrument.pointSize)) return PAPER_CONFIG.execution.fallback.gold.maxSpreadPoints * instrument.pointSize;
      if (Number.isFinite(instrument.pipSize)) return (context.symbol === 'EURUSD' || context.symbol === 'GBPUSD' ? PAPER_CONFIG.execution.fallback.majorForex.maxSpreadPips : PAPER_CONFIG.execution.fallback.minorForex.maxSpreadPips) * instrument.pipSize;
      throw new Error('Instrument pip/point conversion metadata is unavailable.');
    },
    slippageModel: ({ context }) => {
      const instrument = context.instrument || {};
      if (context.symbol === 'XAUUSD' && Number.isFinite(instrument.pointSize)) return PAPER_CONFIG.execution.fallback.gold.slippagePoints * instrument.pointSize;
      if (Number.isFinite(instrument.pipSize)) return (context.symbol === 'EURUSD' || context.symbol === 'GBPUSD' ? PAPER_CONFIG.execution.fallback.majorForex.slippagePips : PAPER_CONFIG.execution.fallback.minorForex.slippagePips) * instrument.pipSize;
      throw new Error('Instrument pip/point conversion metadata is unavailable.');
    },
    commissionModel: ({ symbol }) => {
      const value = PAPER_CONFIG.execution.commissionByInstrument[symbol];
      if (!Number.isFinite(value)) throw new Error(`Commission is not configured for ${symbol}.`);
      return value;
    },
    swapModel: ({ symbol, rollover }) => {
      if (!rollover) return 0;
      const value = PAPER_CONFIG.execution.swapByInstrument[symbol];
      if (!Number.isFinite(value)) throw new Error(`Rollover swap is not configured for ${symbol}.`);
      return value;
    }
  });
  const positionManager = new PositionManager({ repository: tradesRepository });
  const virtualAccount = {
    snapshot: async () => {
      const account = await tradesRepository.getVirtualAccount();
      if (!account || account.mode !== 'PAPER') throw new Error('A configured PAPER virtual account is required.');
      return account;
    }
  };
  const paperTradingEngine = new PaperTradingEngine({
    mode: 'PAPER', safetyGuard, riskEngine, execution, positionManager, virtualAccount
  });
  const brainState = new BrainState();
  const brainEngine = new BrainEngine({
    state: brainState, timeframeManager, m5Engine, m15Engine,
    strategyManager, decisionEngine, decisionCoordinator, riskEngine,
    paperTradingEngine, settingsProvider, healthMonitor,
    accountProvider: async () => tradesRepository.getVirtualAccount(),
    positionsProvider: async () => tradesRepository.listPositions({ status: 'OPEN', limit: 500 }),
    controlsProvider: readBrainSettings
  });
  const analysisService = new MarketAnalysisService({
    marketDataRepository, analysisRepository, decisionsRepository, brainEngine
  });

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
        Promise.all(SUPPORTED_INSTRUMENTS.map(symbol =>
          decisionsRepository.listDecisions(symbol, 500)
        )),
        Promise.all(SUPPORTED_INSTRUMENTS.flatMap(symbol => [
          analysisRepository.getLatestAnalysis(symbol, 'M5'),
          analysisRepository.getLatestAnalysis(symbol, 'M15')
        ]))
      ]);

      const positionList = Array.isArray(positions) ? positions : [];
      const decisionList = decisions.flat();
      const openPositions = positionList.filter(item => item.status === 'OPEN').length;
      const candidateCount = decisionList.filter(item =>
        item.status === 'CANDIDATE' && item.active === true
      ).length;

      const connectorStates = await Promise.all(connectors.map(async item => {
        const health = await heartbeatService.inspect(item.connectorId);
        return {
          ...item,
          online: health.online,
          heartbeatAgeMs: health.ageMs,
          status: health.online ? 'CONNECTED' : 'DISCONNECTED'
        };
      }));

      connectorStates.sort((a, b) =>
        String(b.lastHeartbeatAt || '').localeCompare(String(a.lastHeartbeatAt || ''))
      );

      const primaryConnector = connectorStates[0] || null;
      const notificationList = Object.values(notifications || {})
        .filter(item => item && typeof item === 'object')
        .sort((a, b) => String(b.createdAt || b.timestamp || '')
          .localeCompare(String(a.createdAt || a.timestamp || '')))
        .slice(0, 50);

      const analysisTimes = latestAnalyses
        .filter(Boolean)
        .map(item => item.evaluatedAt)
        .filter(Boolean)
        .sort();
      const lastAnalysisAt = analysisTimes.at(-1) || null;

      const backendStatus = systemStatus?.status || 'RUNNING';
      const connectorStatus = primaryConnector?.status || 'UNKNOWN';

      return {
        mode: 'PAPER',
        status: backendStatus,
        system: {
          status: backendStatus,
          mode: 'PAPER',
          lastAnalysisAt
        },
        systemStatus: systemStatus || null,
        connector: primaryConnector ? {
          status: connectorStatus,
          connectorId: primaryConnector.connectorId,
          version: primaryConnector.version || null,
          terminalStatus: primaryConnector.terminalStatus || null,
          lastHeartbeatAt: primaryConnector.lastHeartbeatAt || null,
          heartbeatAgeMs: primaryConnector.heartbeatAgeMs,
          online: primaryConnector.online
        } : {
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
          emergencyStop: controls?.emergencyStop === true
        },
        account: account || null,
        positions: {
          total: positionList.length,
          open: openPositions,
          closed: positionList.filter(item => item.status === 'CLOSED').length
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
      return analysisService.getSymbolAnalysis({ params, query });
    }
  });

  // -----------------------------------------------
  // Virtual account service
  // -----------------------------------------------

  const accountService = Object.freeze({
    async getVirtualAccount() {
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
  });

  // -----------------------------------------------
  // Decisions service
  // -----------------------------------------------

  const decisionsService = Object.freeze({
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
          decisionsRepository.listDecisions(symbol, limit)
        )
      );

      return results
        .flat()
        .sort((a, b) =>
          String(b.recordedAt || '')
            .localeCompare(String(a.recordedAt || ''))
        )
        .slice(0, limit);
    },

    async getPendingDecisions({ connectorId, symbol = null, limit = 50 } = {}) {
      const symbols = symbol ? [String(symbol).toUpperCase()] : SUPPORTED_INSTRUMENTS;
      if (!connectorId) throw new Error('Authenticated connector identity is required.');
      if (symbols.some(item => !SUPPORTED_INSTRUMENTS.includes(item))) throw new Error('Unsupported instrument.');
      return decisionsRepository.listPendingDecisions({ symbols, connectorId, limit });
    },

    async acknowledgeDecision({ connectorId, symbol, decisionId, status } = {}) {
      if (!connectorId) throw new Error('Authenticated connector identity is required.');
      return decisionsRepository.acknowledgeDecision({ connectorId, symbol, decisionId, status });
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
        throw new Error('Invalid virtual position status.');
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
      const requestedSymbol = query.symbol && query.symbol !== 'all'
        ? String(query.symbol).toUpperCase()
        : null;
      const period = String(query.period || '30d').toLowerCase();
      const periodDays = ({ '7d': 7, '30d': 30, '90d': 90 })[period] || 30;
      const cutoff = Date.now() - periodDays * 24 * 60 * 60 * 1000;

      const allPositions = await tradesRepository.listPositions({ limit: 5000 });
      const completed = allPositions.filter(item => {
        if (!['CLOSED', 'COMPLETED'].includes(item.status)) return false;
        if (requestedSymbol && String(item.symbol).toUpperCase() !== requestedSymbol) return false;
        const at = Date.parse(item.closedAt || item.updatedAt || item.createdAt || '');
        return Number.isFinite(at) && at >= cutoff;
      }).sort((a, b) => Date.parse(a.closedAt || a.updatedAt || a.createdAt) - Date.parse(b.closedAt || b.updatedAt || b.createdAt));

      const pnls = completed.map(item => Number(item.realizedPnl ?? item.pnl ?? 0));
      const wins = pnls.filter(value => value > 0);
      const losses = pnls.filter(value => value < 0);
      const sum = values => values.reduce((total, value) => total + value, 0);
      const netPnl = sum(pnls);
      const grossProfit = sum(wins);
      const grossLoss = Math.abs(sum(losses));

      const summary = {
        mode: 'PAPER',
        totalTrades: completed.length,
        completedTrades: completed.length,
        wins: wins.length,
        losses: losses.length,
        winRate: completed.length ? wins.length / completed.length * 100 : null,
        netPnl,
        realizedPnl: netPnl,
        averagePnl: completed.length ? netPnl / completed.length : null,
        profitFactor: grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? null : 0),
        maxDrawdownPercent: null,
        currency: 'USD'
      };

      let runningPnl = 0;
      const equityCurve = completed.map(item => {
        runningPnl += Number(item.realizedPnl ?? item.pnl ?? 0);
        return {
          time: item.closedAt || item.updatedAt || item.createdAt,
          value: runningPnl
        };
      });

      const symbols = requestedSymbol ? [requestedSymbol] : SUPPORTED_INSTRUMENTS;
      const bySymbol = symbols.map(symbol => {
        const rows = completed.filter(item => String(item.symbol).toUpperCase() === symbol);
        const values = rows.map(item => Number(item.realizedPnl ?? item.pnl ?? 0));
        const symbolWins = values.filter(value => value > 0).length;
        return {
          symbol,
          trades: rows.length,
          netPnl: sum(values),
          winRate: rows.length ? symbolWins / rows.length * 100 : null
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
        throw new TypeError('Settings payload must be an object.');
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
        throw new TypeError('enabled must be a boolean.');
      }

      if (Object.hasOwn(body, 'enabled')) {
        await databaseService.update(
          DB_PATHS.brainSettings,
          {
            enabled: body.enabled,
            mode: 'PAPER',
            updatedAt: new Date().toISOString()
          }
        );
      }

      return readBrainSettings();
    }
  });

  // -----------------------------------------------
  // Health and control services
  // -----------------------------------------------

  const botController = new BotController({
    readinessCheck: async () => {
      const result = await healthMonitor.checkReadiness();
      return result.ready === true;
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

    healthMonitor,
    brainEngine,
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
  app.get('/', (req, res) => {
    res.status(200).json({
      success: true,
      application: APP_NAME,
      service: 'TRADING_BRAIN',
      mode: 'PAPER',
      status: 'RUNNING',
      message: 'TRADING_BRAIN backend is online.',
      requestId: req.id
    });
  });

  // Railway health check.
  app.get('/health', (req, res) => {
    res.status(200).json({
      success: true,
      status: 'RUNNING',
      mode: 'PAPER',

      uptimeSeconds: startupTimestamp
        ? Math.floor(
            (Date.now() - startupTimestamp) / 1000
          )
        : 0,

      timestamp: new Date().toISOString()
    });
  });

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
        .botController.stop(reason.trim(), 'dashboard');

      return res.status(200).json({
        success: true,
        data,
        requestId: req.id
      });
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
    mode: 'PAPER',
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

  if (environment.defaultMode !== 'PAPER') {
    throw new Error(
      'Startup rejected: TRADING_BRAIN must run in PAPER mode.'
    );
  }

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

    console.log('[TRADING_BRAIN] Mode: PAPER');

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
  if (shutdownStarted) return;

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
      mode: 'PAPER',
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

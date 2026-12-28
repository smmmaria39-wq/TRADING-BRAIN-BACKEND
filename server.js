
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

// Backend services
import { ConnectorService } from './src/services/connector.service.js';
import { HeartbeatService } from './src/services/heartbeat.service.js';
import AuthenticationService, {
  verifyDashboardPassword
} from './src/services/authentication.service.js';

// API middleware
import {
  apiRateLimiter
} from './src/api/middleware/rate-limiter.js';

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

let httpServer = null;
let shutdownStarted = false;
let startupTimestamp = null;
let activeServices = null;

/**
 * Read an explicitly configured connector heartbeat age.
 * No default timeout is invented.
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
 * Initializes backend service dependencies.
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
    dashboardCredentialVerifier: async ({ username, password } = {}) => {
      const usernameMatches =
        typeof username === 'string' &&
        Buffer.from(username).length === Buffer.from(environment.dashboardUsername).length &&
        timingSafeEqual(
          Buffer.from(username),
          Buffer.from(environment.dashboardUsername)
        );

      if (!usernameMatches) return null;
      const passwordMatches = await verifyDashboardPassword(
        password,
        environment.dashboardPasswordHash
      );
      return passwordMatches ? environment.dashboardUsername : null;
    }
  });

  const connectorService = new ConnectorService({
    connectorRepository,
    marketDataRepository,
    heartbeatService,
    supportedInstruments: SUPPORTED_INSTRUMENTS,
    supportedTimeframes: SUPPORTED_TIMEFRAMES
  });

  const marketService = Object.freeze({
    async listCandles({
      params,
      query
    } = {}) {
      const limit = Number(query?.limit ?? 100);

      return marketDataRepository.getCandles(
        params.symbol,
        params.timeframe,
        limit
      );
    }
  });

  return Object.freeze({
    connector: connectorService,
    authentication: authenticationService,
    market: marketService,
    heartbeat: heartbeatService
  });
}

/**
 * Creates the Express application.
 */
export function createApp({ services = activeServices } = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Make initialized backend services available to controllers.
  app.locals.services = services || {};
  app.locals.dashboardSessionLifetimeMs = environment.dashboardSessionLifetimeMs;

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

  // Restrict browser origins to configured dashboard origins.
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

  // Response compression.
  app.use(compression());

  // Request body parsing.
  app.use(express.json({
    limit: '1mb',
    strict: true
  }));

  app.use(express.urlencoded({
    extended: false,
    limit: '1mb'
  }));

  app.use(cookieParser());

  // General API rate limiting.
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

  // Railway health-check endpoint.
  app.get('/health', (req, res) => {
    res.status(200).json({
      success: true,
      status: 'RUNNING',
      mode: 'PAPER',
      uptimeSeconds: startupTimestamp
        ? Math.floor((Date.now() - startupTimestamp) / 1000)
        : 0,
      timestamp: new Date().toISOString()
    });
  });

  // Versioned API routes.
  app.use(`${API_PREFIX}/auth`, authRoutes);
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

  // Unknown endpoint handler.
  app.use(notFoundHandler);

  // Central error handler.
  app.use(errorHandler);

  return app;
}

/**
 * Verifies Firebase initialization and database connectivity.
 * The server does not begin listening if this check fails.
 */
async function verifyDatabaseConnection() {
  initializeFirebase();

  await databaseService.get(DB_PATHS.systemStatus);

  console.log('[TRADING_BRAIN] Firebase Admin initialized.');
  console.log('[TRADING_BRAIN] Realtime Database connection verified.');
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
  console.log(`[TRADING_BRAIN] Environment: ${environment.nodeEnv}`);
  console.log(`[TRADING_BRAIN] Mode: ${environment.defaultMode}`);

  if (environment.defaultMode !== 'PAPER') {
    throw new Error(
      'Startup rejected: TRADING_BRAIN must run in PAPER mode.'
    );
  }

  try {
    // Step 1: Initialize and verify Firebase.
    await verifyDatabaseConnection();

    // Step 2: Initialize backend services and dependencies.
    activeServices = initializeServices();

    console.log('[TRADING_BRAIN] Connector repository initialized.');
    console.log('[TRADING_BRAIN] Market-data repository initialized.');
    console.log('[TRADING_BRAIN] Heartbeat service initialized.');
    console.log('[TRADING_BRAIN] Connector service initialized.');
    console.log('[TRADING_BRAIN] Dashboard authentication service initialized.');

    // Step 3: Persist startup status.
    await recordStartup();

    // Step 4: Create the HTTP application with initialized services.
    const app = createApp({
      services: activeServices
    });

    // Step 5: Start listening on Railway's assigned port.
    httpServer = await new Promise((resolveServer, rejectServer) => {
      const server = app.listen(
        environment.port,
        environment.host,
        () => resolveServer(server)
      );

      server.once('error', rejectServer);
    });

    startupTimestamp = Date.now();

    // Step 6: Display successful startup information.
    console.log('');
    console.log('===============================================');
    console.log('  BOT HAS SUCCESSFULLY STARTED');
    console.log('===============================================');
    console.log(`[TRADING_BRAIN] Application: ${APP_NAME}`);
    console.log('[TRADING_BRAIN] Mode: PAPER');
    console.log(`[TRADING_BRAIN] Host: ${environment.host}`);
    console.log(`[TRADING_BRAIN] Port: ${environment.port}`);
    console.log(`[TRADING_BRAIN] API: ${API_PREFIX}`);
    console.log('[TRADING_BRAIN] Health: /health');
    console.log('[TRADING_BRAIN] Connector: INITIALIZED');
    console.log(`[TRADING_BRAIN] Started: ${new Date().toISOString()}`);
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
    console.error(`[TRADING_BRAIN] ${error.message}`);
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

    // Record the stopped state after the HTTP server closes.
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

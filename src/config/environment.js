
// ===============================================
// File: src/config/environment.js
// Purpose:
// Parse and validate environment configuration.
// Normalize Firebase credentials safely.
// Fail fast on invalid production settings.
// ===============================================

const required = (env, key) => {
  const value = env[key]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
};

const list = (value) =>
  String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

// ===============================================
// FIREBASE PRIVATE KEY NORMALIZATION
// ===============================================

function normalizePrivateKey(value) {
  if (!value) return '';

  let key = String(value)
    .replace(/^\uFEFF/, '')
    .trim();

  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }

  return key
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

// ===============================================
// ENVIRONMENT CONFIGURATION
// ===============================================

export function loadEnvironment(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || 'development')
    .trim()
    .toLowerCase();

  const mode = String(env.DEFAULT_MODE || 'PAPER')
    .trim()
    .toUpperCase();

  if (!['PAPER', 'DEMO', 'LIVE'].includes(mode)) {
    throw new Error('DEFAULT_MODE must be exactly PAPER, DEMO or LIVE.');
  }

  const parseBoolean = (key, fallback = false) => {
    const raw = env[key];
    if (raw === undefined || String(raw).trim() === '') return fallback;
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new Error(`${key} must be true or false.`);
  };

  const executionPermissions = Object.freeze({
    PAPER: parseBoolean('PAPER_EXECUTION_ENABLED', false),
    DEMO: parseBoolean('DEMO_EXECUTION_ENABLED', false),
    LIVE: parseBoolean('LIVE_EXECUTION_ENABLED', false)
  });

  const timeframeList = list(
    env.DEFAULT_TIMEFRAMES || 'M5,M15'
  ).map((timeframe) => timeframe.toUpperCase());

  if (
    !timeframeList.includes('M5') ||
    !timeframeList.includes('M15')
  ) {
    throw new Error(
      'DEFAULT_TIMEFRAMES must include both M5 and M15.'
    );
  }

  const origins = list(env.ALLOWED_ORIGINS);

  if (origins.includes('*')) {
    throw new Error(
      'ALLOWED_ORIGINS cannot contain a wildcard when credentials may be used.'
    );
  }

  const port = Number(env.PORT || 8080);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }

  const logLevel = String(env.LOG_LEVEL || 'info')
    .trim()
    .toLowerCase();

  if (!['debug', 'info', 'warn', 'error'].includes(logLevel)) {
    throw new Error(
      'LOG_LEVEL must be debug, info, warn or error.'
    );
  }

  const firebasePrivateKey = normalizePrivateKey(
    env.FIREBASE_PRIVATE_KEY
  );

  const config = {
    appName: String(
      env.APP_NAME || 'TRADING_BRAIN'
    ).trim(),

    nodeEnv,
    port,
    host: '0.0.0.0',

    dashboardUsername: String(
      env.DASHBOARD_USERNAME || ''
    ).trim(),

    dashboardPasswordHash: String(
      env.DASHBOARD_PASSWORD_HASH || ''
    ).trim(),

    dashboardSessionSecret: String(
      env.DASHBOARD_SESSION_SECRET || ''
    ).trim(),

    dashboardSessionLifetimeMs: Number(
      env.DASHBOARD_SESSION_LIFETIME_MS || 0
    ),

    firebase: {
      projectId: String(
        env.FIREBASE_PROJECT_ID || ''
      ).trim(),

      databaseURL: String(
        env.FIREBASE_DATABASE_URL || ''
      ).trim(),

      clientEmail: String(
        env.FIREBASE_CLIENT_EMAIL || ''
      ).trim(),

      privateKey: firebasePrivateKey
    },

    connectorApiSecret: String(
      env.CONNECTOR_API_SECRET || ''
    ).trim(),

    allowedOrigins: origins,
    defaultMode: mode,
    runtimeMode: mode,
    executionPermissions,
    paperExecutionEnabled: executionPermissions.PAPER,
    demoExecutionEnabled: executionPermissions.DEMO,
    liveExecutionEnabled: executionPermissions.LIVE,
    defaultTimeframes: timeframeList,
    logLevel,

    // Explicit PAPER-only maximum stop distances.
    // Values are price distances, not pips or percentages.
    maximumStopDistanceByInstrument: {
      EURUSD: Number(env.PAPER_MAX_STOP_DISTANCE_EURUSD || 0),
      GBPUSD: Number(env.PAPER_MAX_STOP_DISTANCE_GBPUSD || 0),
      XAUUSD: Number(env.PAPER_MAX_STOP_DISTANCE_XAUUSD || 0)
    }
  };

  // =============================================
  // PRODUCTION VALIDATION
  // =============================================

  if (nodeEnv === 'production') {
    for (const key of [
      'FIREBASE_PROJECT_ID',
      'FIREBASE_DATABASE_URL',
      'FIREBASE_CLIENT_EMAIL',
      'FIREBASE_PRIVATE_KEY',
      'CONNECTOR_API_SECRET',
      'DASHBOARD_USERNAME',
      'DASHBOARD_PASSWORD_HASH',
      'DASHBOARD_SESSION_SECRET',
      'DASHBOARD_SESSION_LIFETIME_MS'
    ]) {
      required(env, key);
    }

    if (config.dashboardSessionSecret.length < 32) {
      throw new Error(
        'DASHBOARD_SESSION_SECRET must contain at least 32 characters.'
      );
    }

    if (
      !Number.isSafeInteger(config.dashboardSessionLifetimeMs) ||
      config.dashboardSessionLifetimeMs < 60000
    ) {
      throw new Error(
        'DASHBOARD_SESSION_LIFETIME_MS must be an integer of at least 60000 milliseconds.'
      );
    }

    if (!origins.length) {
      throw new Error(
        'ALLOWED_ORIGINS must contain at least one exact dashboard origin in production.'
      );
    }

    if (!/^https:\/\//i.test(config.firebase.databaseURL)) {
      throw new Error(
        'FIREBASE_DATABASE_URL must be a valid HTTPS Realtime Database URL in production.'
      );
    }

    if (
      !config.firebase.privateKey.includes(
        '-----BEGIN PRIVATE KEY-----'
      ) ||
      !config.firebase.privateKey.includes(
        '-----END PRIVATE KEY-----'
      )
    ) {
      throw new Error(
        'FIREBASE_PRIVATE_KEY must contain valid PEM markers.'
      );
    }
  }

  Object.freeze(config.firebase);
  Object.freeze(config.allowedOrigins);
  Object.freeze(config.defaultTimeframes);
  Object.freeze(config.maximumStopDistanceByInstrument);

  return Object.freeze(config);
}

// ===============================================
// LOAD ENVIRONMENT
// ===============================================

export const environment = loadEnvironment();

export function isExecutionEnabled(mode = environment.defaultMode) {
  const normalized = String(mode || '').trim().toUpperCase();
  if (!['PAPER', 'DEMO', 'LIVE'].includes(normalized)) return false;
  return environment.executionPermissions[normalized] === true;
}

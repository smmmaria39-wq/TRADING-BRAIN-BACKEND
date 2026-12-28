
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
    throw new Error(
      `Missing required environment variable: ${key}`
    );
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

  // Remove matching surrounding quotation marks.
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }

  // Convert escaped line endings into real line endings.
  key = key
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n');

  // Normalize Windows and legacy line endings.
  key = key
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  return key;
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

  if (mode !== 'PAPER') {
    throw new Error(
      'DEFAULT_MODE must be PAPER. Live execution is not supported.'
    );
  }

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

  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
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

  // Normalize Firebase credentials.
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

    defaultTimeframes: timeframeList,

    logLevel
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
        'FIREBASE_PRIVATE_KEY must contain a valid PEM private key with BEGIN PRIVATE KEY and END PRIVATE KEY markers.'
      );
    }
  }

  // =============================================
  // FREEZE CONFIGURATION
  // =============================================

  Object.freeze(config.firebase);
  Object.freeze(config.allowedOrigins);
  Object.freeze(config.defaultTimeframes);

  return Object.freeze(config);
}

// ===============================================
// LOAD ENVIRONMENT
// ===============================================

export const environment = loadEnvironment();

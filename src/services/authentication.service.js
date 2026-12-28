// ===============================================
// File: src/services/authentication.service.js
// Purpose: Create and verify signed dashboard sessions and timing-safe connector credentials.
// ===============================================

import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const HASH_KEY_LENGTH = 64;
const HASH_N = 16384;
const HASH_R = 8;
const HASH_P = 1;

const safeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Create DASHBOARD_PASSWORD_HASH values in the format used by this service. */
export async function createDashboardPasswordHash(password) {
  if (typeof password !== 'string' || password.length < 12) {
    throw new Error('Dashboard password must contain at least 12 characters.');
  }

  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, HASH_KEY_LENGTH, {
    N: HASH_N,
    r: HASH_R,
    p: HASH_P
  });

  return [
    'scrypt',
    HASH_N,
    HASH_R,
    HASH_P,
    salt.toString('base64url'),
    Buffer.from(derived).toString('base64url')
  ].join('$');
}

export async function verifyDashboardPassword(password, encodedHash) {
  if (typeof password !== 'string' || typeof encodedHash !== 'string') {
    return false;
  }

  const parts = encodedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const [algorithm, nText, rText, pText, saltText, keyText] = parts;
  const N = Number(nText);
  const r = Number(rText);
  const p = Number(pText);

  // Bound parameters before invoking scrypt on untrusted configuration.
  if (
    algorithm !== 'scrypt' ||
    !Number.isInteger(N) || N < 16384 || N > 65536 ||
    !Number.isInteger(r) || r < 1 || r > 8 ||
    !Number.isInteger(p) || p < 1 || p > 2
  ) return false;

  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(keyText, 'base64url');
    if (salt.length < 16 || salt.length > 64 || expected.length !== HASH_KEY_LENGTH) {
      return false;
    }

    const actual = Buffer.from(await scrypt(password, salt, HASH_KEY_LENGTH, { N, r, p }));
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export class AuthenticationService {
  constructor({
    sessionSecret,
    sessionLifetimeMs,
    connectorSecret,
    dashboardCredentialVerifier,
    clock = () => Date.now()
  } = {}) {
    if (typeof sessionSecret !== 'string' || sessionSecret.length < 32) {
      throw new Error('A sessionSecret of at least 32 characters must be injected.');
    }
    if (!Number.isFinite(sessionLifetimeMs) || sessionLifetimeMs <= 0) {
      throw new Error('sessionLifetimeMs must be explicitly configured.');
    }
    if (typeof connectorSecret !== 'string' || !connectorSecret) {
      throw new Error('connectorSecret must be injected.');
    }
    if (typeof dashboardCredentialVerifier !== 'function') {
      throw new Error('A dashboardCredentialVerifier must be injected.');
    }

    this.secret = sessionSecret;
    this.lifetime = sessionLifetimeMs;
    this.connectorSecret = connectorSecret;
    this.dashboardCredentialVerifier = dashboardCredentialVerifier;
    this.clock = clock;
  }

  async authenticateDashboard(credentials) {
    const subject = await this.dashboardCredentialVerifier(credentials);
    if (typeof subject !== 'string' || !subject.trim()) {
      return { authenticated: false };
    }
    return { authenticated: true, session: this.createDashboardSession(subject) };
  }

  createDashboardSession(subject) {
    if (typeof subject !== 'string' || !subject.trim()) {
      throw new Error('Session subject is required.');
    }

    const now = this.clock();
    const payload = Buffer.from(JSON.stringify({
      sub: subject,
      iat: now,
      exp: now + this.lifetime,
      nonce: randomBytes(12).toString('hex')
    })).toString('base64url');
    const signature = createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');

    return `${payload}.${signature}`;
  }

  verifyDashboardSession(token) {
    if (typeof token !== 'string') return { valid: false, reason: 'MALFORMED' };
    const [payload, signature, ...extra] = token.split('.');
    if (!payload || !signature || extra.length) return { valid: false, reason: 'MALFORMED' };

    const expected = createHmac('sha256', this.secret).update(payload).digest('base64url');
    if (!safeEqual(signature, expected)) return { valid: false, reason: 'INVALID_SIGNATURE' };

    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.sub || !Number.isFinite(data.exp) || data.exp <= this.clock()) {
        return { valid: false, reason: 'EXPIRED' };
      }
      return {
        valid: true,
        subject: data.sub,
        expiresAt: new Date(data.exp).toISOString()
      };
    } catch {
      return { valid: false, reason: 'MALFORMED' };
    }
  }

  verifyConnectorSecret(candidate) {
    return typeof candidate === 'string' && safeEqual(candidate, this.connectorSecret);
  }
}

export default AuthenticationService;


/**
 * File: src/monitoring/health-monitor.js
 *
 * Purpose:
 * - Report application readiness.
 * - Fail closed when required readiness checks fail or are missing.
 * - Keep process health separate from broker execution readiness.
 * - Require connector, account, risk, emergency-stop, and execution
 *   permission checks for DEMO and LIVE modes.
 * - Persist readiness status when persistence is enabled.
 *
 * Important:
 * - Readiness does not itself authorize a trade.
 * - Broker execution must independently enforce permissions and risk controls.
 * - PAPER mode never reports broker execution as available.
 */

import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
import { environment } from '../config/environment.js';

const VALID_MODES = new Set(['PAPER', 'DEMO', 'LIVE']);

const BASE_REQUIRED_CHECKS = Object.freeze([
  'firebase',
  'configuredMode'
]);

const CORE_READINESS_CHECKS = Object.freeze(['connector', 'account', 'risk', 'emergencyStop']);
const BROKER_REQUIRED_CHECKS = Object.freeze([...CORE_READINESS_CHECKS, 'executionPermission']);

function normalizeMode(mode) {
  const normalized = String(mode || 'PAPER').toUpperCase();

  if (!VALID_MODES.has(normalized)) {
    throw new Error(`Unsupported health-monitor mode: ${normalized}`);
  }

  return normalized;
}

function normalizeCheckResult(value) {
  if (value === true) {
    return {
      ok: true,
      details: null
    };
  }

  if (value === false || value == null) {
    return {
      ok: false,
      details: null
    };
  }

  if (typeof value === 'object' && !Array.isArray(value)) {
    return {
      ok: value.ok === true,
      details: value.details ?? null,
      ...(value.error ? { error: String(value.error) } : {})
    };
  }

  return {
    ok: false,
    details: null,
    error: 'Check returned an invalid result.'
  };
}

export class HealthMonitor {
  constructor({
    checks = {},
    maxActivityAgeMs,
    mode = environment.defaultMode || 'PAPER',
    clock = () => Date.now(),
    persist = true
  } = {}) {
    if (!checks || typeof checks !== 'object' || Array.isArray(checks)) {
      throw new TypeError('checks must be an object of check functions.');
    }

    if (typeof clock !== 'function') {
      throw new TypeError('clock must be a function.');
    }

    if (
      maxActivityAgeMs !== undefined &&
      (!Number.isFinite(maxActivityAgeMs) || maxActivityAgeMs <= 0)
    ) {
      throw new Error('maxActivityAgeMs must be positive.');
    }

    if (typeof persist !== 'boolean') {
      throw new TypeError('persist must be a boolean.');
    }

    this.checks = checks;
    this.maxActivityAgeMs = maxActivityAgeMs;
    this.mode = normalizeMode(mode);
    this.clock = clock;
    this.persist = persist;
  }

  /**
   * Run all configured checks independently.
   *
   * A failed check is recorded without preventing other checks from running.
   * Exceptions are treated as failed checks.
   */
  async checkReadiness(context = {}) {
    const results = {};

    for (const [name, check] of Object.entries(this.checks)) {
      try {
        if (typeof check !== 'function') {
          throw new TypeError('Check must be a function.');
        }

        const value = await check(context);
        results[name] = normalizeCheckResult(value);
      } catch (error) {
        results[name] = {
          ok: false,
          details: null,
          error: error?.message || 'Check failed.'
        };
      }
    }

    const configured = Object.keys(this.checks).length > 0;
    const brokerMode = ['DEMO', 'LIVE'].includes(this.mode);

    const requiredChecks = brokerMode
      ? [...BASE_REQUIRED_CHECKS, ...BROKER_REQUIRED_CHECKS]
      : [...BASE_REQUIRED_CHECKS, ...CORE_READINESS_CHECKS];

    const missingChecks = requiredChecks.filter(
      name => !Object.hasOwn(results, name)
    );

    const failedChecks = Object.entries(results)
      .filter(([, result]) => result.ok !== true)
      .map(([name]) => name);

    const allChecksPassed =
      configured &&
      missingChecks.length === 0 &&
      failedChecks.length === 0;

    const coreGates = Object.fromEntries(CORE_READINESS_CHECKS.map(name => [name, { ok: results[name]?.ok === true, blocker: results[name]?.ok === true ? null : `${name.toUpperCase()}_NOT_READY`, details: results[name]?.details ?? null }]));
    const coreGatesPassed = CORE_READINESS_CHECKS.every(name => coreGates[name].ok);
    const brokerChecksPassed = brokerMode ? BROKER_REQUIRED_CHECKS.every(name => results[name]?.ok === true) : false;

    const ready =
      allChecksPassed && coreGatesPassed && (!brokerMode || brokerChecksPassed);

    const reasons = [];

    if (!configured) {
      reasons.push('NO_READINESS_CHECKS_CONFIGURED');
    }

    for (const name of missingChecks) {
      reasons.push(`${name.toUpperCase()}_CHECK_NOT_CONFIGURED`);
    }

    for (const name of failedChecks) {
      reasons.push(`${name.toUpperCase()}_NOT_READY`);
    }

    const checkedAtMs = this.clock();
    const checkedAt = new Date(checkedAtMs);

    if (!Number.isFinite(checkedAtMs) || Number.isNaN(checkedAt.getTime())) {
      throw new Error('HealthMonitor clock returned an invalid timestamp.');
    }

    const status = {
      schemaVersion: 3,
      status: ready ? 'READY' : 'NOT_READY',
      ready,
      mode: this.mode,

      // This describes the running process, not broker readiness.
      processHealthy: true,

      // PAPER mode deliberately does not advertise broker execution.
      brokerExecutionReady:
        brokerMode && ready && brokerChecksPassed,

      connectorReady: results.connector?.ok === true,
      accountReady: results.account?.ok === true,
      riskReady: results.risk?.ok === true,
      readinessGates: coreGates,
      connectorBlockers: coreGates.connector.ok ? [] : ['CONNECTOR_NOT_READY'],
      accountBlockers: coreGates.account.ok ? [] : ['ACCOUNT_NOT_READY'],
      riskBlockers: coreGates.risk.ok ? [] : ['RISK_NOT_READY'],
      emergencyStopBlockers: coreGates.emergencyStop.ok ? [] : ['EMERGENCYSTOP_NOT_READY'],

      emergencyStopClear:
        results.emergencyStop?.ok === true,

      executionPermissionGranted:
        results.executionPermission?.ok === true,

      checkedAt: checkedAt.toISOString(),
      checks: results,
      reasons: [...new Set(reasons)]
    };

    if (this.persist) {
      // Do not silently claim persistence succeeded if the database write fails.
      await databaseService.set(DB_PATHS.systemStatus, status);
    }

    return status;
  }
}

export const healthMonitor = new HealthMonitor();

export default healthMonitor;


/**
 * File: src/monitoring/health-monitor.js
 *
 * Purpose:
 * - Report application readiness.
 * - Fail closed when required readiness checks fail.
 * - Keep process health separate from broker execution readiness.
 * - Persist readiness status when persistence is enabled.
 */

import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';
import { environment } from '../config/environment.js';

export class HealthMonitor {
  constructor({
    checks = {},
    maxActivityAgeMs,
    mode = environment.defaultMode || 'PAPER',
    clock = () => Date.now(),
    persist = true
  } = {}) {
    this.checks = checks;
    this.maxActivityAgeMs = maxActivityAgeMs;
    this.mode = String(mode).toUpperCase();
    this.clock = clock;
    this.persist = persist;

    if (
      maxActivityAgeMs !== undefined &&
      (!Number.isFinite(maxActivityAgeMs) || maxActivityAgeMs <= 0)
    ) {
      throw new Error('maxActivityAgeMs must be positive.');
    }
  }

  async checkReadiness(context = {}) {
    const results = {};

    // Execute each configured readiness check independently.
    for (const [name, check] of Object.entries(this.checks)) {
      try {
        if (typeof check !== 'function') {
          throw new TypeError('Check must be a function.');
        }

        const value = await check(context);

        results[name] = {
          ok: value === true || value?.ok === true,
          details:
            value && typeof value === 'object'
              ? value.details ?? null
              : null
        };
      } catch (error) {
        results[name] = {
          ok: false,
          error: error?.message || 'Check failed.'
        };
      }
    }

    const configured = Object.keys(this.checks).length > 0;
    const allChecksPassed = Object.values(results).every(
      (result) => result.ok
    );

    const brokerMode = ['DEMO', 'LIVE'].includes(this.mode);

    // DEMO and LIVE require all critical broker-readiness checks.
    const brokerChecksPassed =
      results.connector?.ok === true &&
      results.account?.ok === true &&
      results.risk?.ok === true &&
      results.emergencyStop?.ok === true;

    const ready =
      configured &&
      allChecksPassed &&
      (!brokerMode || brokerChecksPassed);

    const reasons = Object.entries(results)
      .filter(([, result]) => !result.ok)
      .map(([name]) => `${name.toUpperCase()}_NOT_READY`);

    if (!configured) {
      reasons.push('NO_READINESS_CHECKS_CONFIGURED');
    }

    if (brokerMode) {
      for (const requiredCheck of [
        'connector',
        'account',
        'risk',
        'emergencyStop'
      ]) {
        if (!results[requiredCheck]) {
          reasons.push(
            `${requiredCheck.toUpperCase()}_CHECK_NOT_CONFIGURED`
          );
        }
      }
    }

    const status = {
      schemaVersion: 2,
      status: ready ? 'READY' : 'NOT_READY',
      ready,
      mode: this.mode,
      processHealthy: true,
      connectorReady: results.connector?.ok === true,
      accountReady: results.account?.ok === true,
      checkedAt: new Date(this.clock()).toISOString(),
      checks: results,
      reasons
    };

    if (this.persist) {
      await databaseService.set(DB_PATHS.systemStatus, status);
    }

    return status;
  }
}

export const healthMonitor = new HealthMonitor();

export default healthMonitor;

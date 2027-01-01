// ===============================================
// File: src/risk/safety.guard.js
// Purpose: Fail-closed mode, account binding, emergency and freshness gates.
// ===============================================
const MODES = new Set(['PAPER', 'DEMO', 'LIVE']);

export class SafetyGuard {
  constructor({ mode = 'PAPER', controlsProvider, readinessCheck, freshnessCheck, duplicateCheck, settingsValidator, accountBindingCheck, connectorHealthCheck, emergencyStopProvider } = {}) {
    if (!MODES.has(mode)) throw new Error('Unsupported safety-guard mode.');
    this.mode = mode;
    this.controlsProvider = controlsProvider;
    this.readinessCheck = readinessCheck;
    this.freshnessCheck = freshnessCheck;
    this.duplicateCheck = duplicateCheck;
    this.settingsValidator = settingsValidator;
    this.accountBindingCheck = accountBindingCheck;
    this.connectorHealthCheck = connectorHealthCheck;
    this.emergencyStopProvider = emergencyStopProvider;
  }

  async evaluate(context = {}) {
    const reasons = [];
    const mode = context.mode || this.mode;
    if (!MODES.has(mode) || mode !== this.mode) reasons.push('MODE_MISMATCH');
    const checks = [
      ['readiness', this.readinessCheck, 'NOT_READY'],
      ['freshness', this.freshnessCheck, 'STALE_DATA'],
      ['duplicate', this.duplicateCheck, 'DUPLICATE_CANDIDATE'],
      ['settings', this.settingsValidator, 'INVALID_SETTINGS'],
      ['accountBinding', this.accountBindingCheck, 'ACCOUNT_BINDING_FAILED'],
      ['connectorHealth', this.connectorHealthCheck, 'CONNECTOR_NOT_READY']
    ];

    if (typeof this.controlsProvider !== 'function') reasons.push('CONTROLS_UNAVAILABLE');
    else {
      try {
        const controls = await this.controlsProvider({ mode, context });
        if (controls?.enabled !== true) reasons.push('BOT_DISABLED');
        if (controls?.paused === true) reasons.push('MANUALLY_PAUSED');
        if (controls?.emergencyStop === true) reasons.push('EMERGENCY_STOP');
        if (controls?.mode && controls.mode !== mode) reasons.push('MODE_MISMATCH');
      } catch { reasons.push('CONTROLS_UNAVAILABLE'); }
    }

    if (typeof this.emergencyStopProvider !== 'function') {
      reasons.push('EMERGENCY_STOP_STATE_UNAVAILABLE');
    } else {
      try { if (await this.emergencyStopProvider({ mode, context }) !== false) reasons.push('EMERGENCY_STOP_STATE_UNCONFIRMED_OR_ACTIVE'); }
      catch { reasons.push('EMERGENCY_STOP_STATE_UNAVAILABLE'); }
    }

    for (const [name, fn, code] of checks) {
      if (typeof fn !== 'function') {
        // Account/connector checks are mandatory for DEMO/LIVE; optional legacy
        // checks remain fail-closed too because the caller cannot prove readiness.
        reasons.push(`${name.toUpperCase()}_CHECK_UNAVAILABLE`);
        continue;
      }
      try {
        const result = await fn({ ...context, mode });
        if (name === 'duplicate' ? result === true : result !== true) reasons.push(code);
      } catch { reasons.push(`${name.toUpperCase()}_CHECK_FAILED`); }
    }
    const uniqueReasons = [...new Set(reasons)];
    const gates = {
      connector: uniqueReasons.filter(code => code.includes('CONNECTOR') || code === 'HEARTBEAT_NOT_READY'),
      account: uniqueReasons.filter(code => code.includes('ACCOUNT') || code.includes('BINDING')),
      risk: uniqueReasons.filter(code => code.includes('RISK') || code.includes('LIMIT') || code.includes('SETTINGS')),
      emergencyStop: uniqueReasons.filter(code => code.includes('EMERGENCY_STOP') || code === 'EMERGENCY_STOP')
    };
    return { allowed: uniqueReasons.length === 0, mode, readiness: uniqueReasons.length ? 'BLOCKED' : 'READY', gates, reasons: uniqueReasons };
  }

  async assertAllowed(context = {}) {
    const result = await this.evaluate(context);
    if (!result.allowed) {
      const error = new Error(`Risk/safety gate blocked: ${result.reasons.join(', ')}`);
      error.code = 'SAFETY_GATE_BLOCKED'; error.reasons = result.reasons; error.mode = result.mode;
      throw error;
    }
    return result;
  }
}
export default SafetyGuard;

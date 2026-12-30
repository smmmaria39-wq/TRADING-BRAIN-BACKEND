// ===============================================
// File: src/risk/safety.guard.js
// Purpose: Final fail-closed PAPER gate for controls, readiness and data freshness.
// ===============================================
export class SafetyGuard {
  constructor({ mode = 'PAPER', controlsProvider, readinessCheck, freshnessCheck, duplicateCheck, settingsValidator } = {}) {
    this.mode = mode; this.controlsProvider = controlsProvider; this.readinessCheck = readinessCheck; this.freshnessCheck = freshnessCheck; this.duplicateCheck = duplicateCheck; this.settingsValidator = settingsValidator;
  }
  async evaluate(context = {}) {
    const reasons = [];
    if (this.mode !== 'PAPER' || context.mode && context.mode !== 'PAPER') reasons.push('UNSUPPORTED_MODE');
    if (typeof this.controlsProvider !== 'function') reasons.push('CONTROLS_UNAVAILABLE');
    else {
      try { const controls = await this.controlsProvider(); if (controls?.enabled !== true) reasons.push('BOT_DISABLED'); if (controls?.paused === true) reasons.push('MANUALLY_PAUSED'); if (controls?.emergencyStop === true) reasons.push('EMERGENCY_STOP'); if (controls?.mode && controls.mode !== 'PAPER') reasons.push('UNSUPPORTED_MODE'); }
      catch { reasons.push('CONTROLS_UNAVAILABLE'); }
    }
    for (const [name, fn, code] of [['readiness', this.readinessCheck, 'NOT_READY'], ['freshness', this.freshnessCheck, 'STALE_DATA'], ['duplicate', this.duplicateCheck, 'DUPLICATE_CANDIDATE'], ['settings', this.settingsValidator, 'INVALID_SETTINGS']]) {
      if (typeof fn !== 'function') { reasons.push(`${name.toUpperCase()}_CHECK_UNAVAILABLE`); continue; }
      try { const result = await fn(context); if (name === 'duplicate' ? result === true : result !== true) reasons.push(code); }
      catch { reasons.push(`${name.toUpperCase()}_CHECK_FAILED`); }
    }
    return { allowed: reasons.length === 0, mode: 'PAPER', reasons };
  }
  async assertAllowed(context = {}) {
    const result = await this.evaluate(context);
    if (!result.allowed) { const error = new Error(`Simulation blocked: ${result.reasons.join(', ')}`); error.code = 'SAFETY_GATE_BLOCKED'; error.reasons = result.reasons; throw error; }
    return result;
  }
}
export default SafetyGuard;

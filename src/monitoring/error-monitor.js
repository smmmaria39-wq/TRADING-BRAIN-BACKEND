// ===============================================
// File: src/monitoring/error-monitor.js
// Purpose: Normalize operational errors, redact sensitive details and forward safe diagnostics.
// ===============================================


const SECRET_PATTERN = /(password|secret|token|private.?key|authorization|credential)/i;
function safeContext(input = {}) { return Object.fromEntries(Object.entries(input).map(([key,value]) => [key, SECRET_PATTERN.test(key) ? '[REDACTED]' : value])); }
export class ErrorMonitor {
  constructor({ logger } = {}) { if (!logger || typeof logger.error !== 'function') throw new TypeError('A logger with error() is required.'); this.logger = logger; this.count = 0; }
  async capture(error, context = {}) {
    this.count += 1;
    const record = { name: error?.name || 'Error', message: String(error?.message || 'Unknown error'), code: error?.code || 'UNCLASSIFIED', capturedAt: new Date().toISOString(), context: safeContext(context) };
    await this.logger.error('Operational error captured', { correlationId: context.correlationId || null, context: record });
    return record;
  }
  getCount() { return this.count; }
}
export default ErrorMonitor;

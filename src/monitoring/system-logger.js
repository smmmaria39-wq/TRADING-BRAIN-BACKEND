// ===============================================
// File: src/monitoring/system-logger.js
// Purpose: Write structured, secret-safe operational logs with timestamps and correlation IDs.
// ===============================================

import { databaseService } from '../database/database.service.js';
import { paths } from '../database/database.schema.js';

const LEVELS = Object.freeze(['debug', 'info', 'warn', 'error']);
const REDACT = /password|secret|token|authorization|private.?key|credential/i;
function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, REDACT.test(k) ? '[REDACTED]' : sanitize(v)]));
  if (typeof value === 'string') return value.replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]');
  return value;
}
export class SystemLogger {
  constructor({ level = 'info', writer = databaseService, consoleLike = console } = {}) {
    if (!LEVELS.includes(level)) throw new Error('Unsupported log level.'); this.level = level; this.writer = writer; this.console = consoleLike;
  }
  async log(level, message, { correlationId = null, context = {} } = {}) {
    if (!LEVELS.includes(level)) throw new Error('Invalid log level.');
    if (LEVELS.indexOf(level) < LEVELS.indexOf(this.level)) return null;
    const now = new Date(); const date = now.toISOString().slice(0,10);
    const record = { timestamp: now.toISOString(), level, message: String(message), correlationId, context: sanitize(context) };
    if (this.writer?.push) await this.writer.push(paths.logs(date, `${now.getTime()}-${Math.random().toString(36).slice(2,10)}`), record);
    const method = level === 'debug' ? 'log' : level; this.console?.[method]?.(record);
    return record;
  }
  debug(message, options) { return this.log('debug', message, options); }
  info(message, options) { return this.log('info', message, options); }
  warn(message, options) { return this.log('warn', message, options); }
  error(message, options) { return this.log('error', message, options); }
}
export const systemLogger = new SystemLogger();
export default systemLogger;

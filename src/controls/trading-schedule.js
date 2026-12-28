// ===============================================
// File: src/controls/trading-schedule.js
// Purpose: Apply explicitly configured analysis windows with timezone-aware checks.
// ===============================================
const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export class TradingSchedule {
  constructor({ enabled = false, timezone = 'UTC', windows = [] } = {}) {
    this.enabled = enabled; this.timezone = timezone; this.windows = windows;
    try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date()); } catch { throw new Error(`Invalid schedule timezone: ${timezone}`); }
    for (const w of windows) if (!Number.isInteger(w.day) || w.day < 0 || w.day > 6 || !validTime(w.start) || !validTime(w.end) || w.start >= w.end) throw new Error('Invalid schedule window; use day 0-6 and HH:mm start/end.');
  }
  isAllowed(at = new Date()) {
    if (!this.enabled) return true;
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: this.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
    const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
    const day = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(values.weekday);
    const current = `${values.hour}:${values.minute}`;
    return this.windows.some(w => w.day === day && current >= w.start && current < w.end);
  }
  assertAllowed(at) { if (!this.isAllowed(at)) { const error = new Error('Analysis is outside the configured schedule.'); error.code = 'OUTSIDE_SCHEDULE'; throw error; } return true; }
}
export const tradingSchedule = new TradingSchedule();

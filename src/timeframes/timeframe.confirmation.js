// ===============================================
// File: src/timeframes/timeframe.confirmation.js
// Purpose: Require matching M5 and M15 signal directions before allowing a candidate.
// ===============================================

const SIGNAL_STATUSES = new Set(['SIGNAL', 'CANDIDATE', 'CONFIRMED']);
const VALID_DIRECTIONS = new Set(['LONG', 'SHORT', 'BUY', 'SELL', 'BULLISH', 'BEARISH']);
const normalizeDirection = direction => ({ BUY: 'LONG', BULLISH: 'LONG', SELL: 'SHORT', BEARISH: 'SHORT' })[direction] ?? direction;

export function confirmTimeframes({ m5, m15 } = {}) {
  if (!m5 || typeof m5 !== 'object' || !m15 || typeof m15 !== 'object') throw new TypeError('Both M5 and M15 analysis results are required.');
  const m5Direction = normalizeDirection(String(m5.direction ?? '').toUpperCase());
  const m15Direction = normalizeDirection(String(m15.direction ?? '').toUpperCase());
  const m5Signal = SIGNAL_STATUSES.has(String(m5.status ?? '').toUpperCase()) && VALID_DIRECTIONS.has(m5Direction);
  const m15Signal = SIGNAL_STATUSES.has(String(m15.status ?? '').toUpperCase()) && VALID_DIRECTIONS.has(m15Direction);
  const agreement = m5Signal && m15Signal && m5Direction === m15Direction;
  const reasons = [];
  if (!m5Signal) reasons.push('M5_NO_VALID_SIGNAL');
  if (!m15Signal) reasons.push('M15_NO_VALID_SIGNAL');
  if (m5Signal && m15Signal && m5Direction !== m15Direction) reasons.push('TIMEFRAME_DIRECTION_MISMATCH');
  return {
    status: agreement ? 'CONFIRMED' : 'NO_CANDIDATE',
    confirmed: agreement,
    direction: agreement ? m5Direction : 'NEUTRAL',
    timeframes: { M5: { status: m5.status ?? 'UNKNOWN', direction: m5Direction || 'NEUTRAL', sourceTimestamp: m5.sourceTimestamp ?? null }, M15: { status: m15.status ?? 'UNKNOWN', direction: m15Direction || 'NEUTRAL', sourceTimestamp: m15.sourceTimestamp ?? null } },
    reasons,
    confirmedAt: new Date().toISOString()
  };
}

export default confirmTimeframes;

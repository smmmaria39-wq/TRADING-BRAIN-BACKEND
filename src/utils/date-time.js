// ===============================================
// File: src/utils/date-time.js
// Purpose: Handle UTC timestamps, candle boundaries and completed-candle ordering.
// ===============================================

import { TIMEFRAME_SECONDS, isSupportedTimeframe } from '../constants/timeframes.js';

export function parseUtcTimestamp(value, name = 'timestamp') {
  let milliseconds;
  if (typeof value === 'number') milliseconds = value;
  else if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) throw new TypeError(`${name} string must include an explicit UTC marker or timezone offset.`);
    milliseconds = Date.parse(text);
  }
  else throw new TypeError(`${name} must be ISO-8601 text or Unix milliseconds.`);
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) throw new RangeError(`${name} is invalid.`);
  return milliseconds;
}

export function toUtcIso(value) {
  return new Date(parseUtcTimestamp(value)).toISOString();
}

export function timeframeDurationMs(timeframe) {
  if (!isSupportedTimeframe(timeframe)) throw new RangeError(`Unsupported timeframe: ${timeframe}`);
  return TIMEFRAME_SECONDS[timeframe] * 1000;
}

export function candleCloseTime(openTime, timeframe) {
  return parseUtcTimestamp(openTime, 'openTime') + timeframeDurationMs(timeframe);
}

export function isCandleCompleted(candle, timeframe, now = Date.now()) {
  if (!candle || typeof candle !== 'object') throw new TypeError('candle must be an object.');
  const currentTime = parseUtcTimestamp(now, 'now');
  return candleCloseTime(candle.timestamp ?? candle.openTime, timeframe) <= currentTime;
}

export function sortCandlesChronologically(candles, { timeframe, requireUnique = true } = {}) {
  if (!Array.isArray(candles)) throw new TypeError('candles must be an array.');
  if (!isSupportedTimeframe(timeframe)) throw new RangeError('A supported timeframe is required.');
  const normalized = candles.map((candle, index) => {
    if (!candle || typeof candle !== 'object') throw new TypeError(`candles[${index}] must be an object.`);
    const timestamp = parseUtcTimestamp(candle.timestamp ?? candle.openTime, `candles[${index}].timestamp`);
    for (const field of ['open', 'high', 'low', 'close']) {
      if (typeof candle[field] !== 'number' || !Number.isFinite(candle[field])) throw new TypeError(`candles[${index}].${field} must be a finite number.`);
    }
    if (candle.high < candle.low || candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close)) {
      throw new RangeError(`candles[${index}] has invalid OHLC relationships.`);
    }
    return { ...candle, timestamp, timeframe };
  }).sort((a, b) => a.timestamp - b.timestamp);
  for (let index = 1; index < normalized.length; index += 1) {
    if (requireUnique && normalized[index].timestamp === normalized[index - 1].timestamp) {
      throw new Error(`Duplicate ${timeframe} candle timestamp: ${normalized[index].timestamp}`);
    }
    if (normalized[index].timestamp < normalized[index - 1].timestamp) throw new Error('Candle chronology is invalid.');
  }
  return normalized;
}

export function selectCompletedCandles(candles, timeframe, now = Date.now()) {
  const sorted = sortCandlesChronologically(candles, { timeframe });
  const currentTime = parseUtcTimestamp(now, 'now');
  return sorted.filter(candle => candleCloseTime(candle.timestamp, timeframe) <= currentTime);
}

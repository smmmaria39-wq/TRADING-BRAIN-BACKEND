// ===============================================
// File: src/utils/identifiers.js
// Purpose: Generate stable, deterministic IDs for market, decision and event records.
// ===============================================

import { createHash, randomUUID } from 'node:crypto';
import { parseUtcTimestamp } from './date-time.js';

function normalizePart(value, name) {
  if (value === undefined || value === null || String(value).trim() === '') throw new TypeError(`${name} is required.`);
  return String(value).trim();
}

export function stableId(namespace, parts) {
  const scope = normalizePart(namespace, 'namespace');
  if (!Array.isArray(parts) || parts.length === 0) throw new TypeError('parts must be a non-empty array.');
  const canonical = parts.map((part, index) => normalizePart(part, `parts[${index}]`));
  const digest = createHash('sha256').update(JSON.stringify([scope, ...canonical])).digest('hex');
  return `${scope}_${digest.slice(0, 32)}`;
}

export function createCandleId(symbol, timeframe, timestamp) {
  return stableId('candle', [normalizePart(symbol, 'symbol').toUpperCase(), normalizePart(timeframe, 'timeframe').toUpperCase(), String(parseUtcTimestamp(timestamp, 'timestamp'))]);
}

export function createDecisionId(symbol, sourceCandleId) {
  return stableId('decision', [normalizePart(symbol, 'symbol').toUpperCase(), normalizePart(sourceCandleId, 'sourceCandleId')]);
}

export function createEventId(eventType, sourceId, occurredAt) {
  return stableId('event', [eventType, sourceId, String(parseUtcTimestamp(occurredAt, 'occurredAt'))]);
}

export function createCorrelationId() {
  return randomUUID();
}

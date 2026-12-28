// ===============================================
// File: src/utils/calculations.js
// Purpose: Provide pure numeric helpers with explicit input validation.
// ===============================================

export function assertFiniteNumber(value, name = 'value') {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`);
  }
  return value;
}

export function assertPositiveNumber(value, name = 'value') {
  assertFiniteNumber(value, name);
  if (value <= 0) throw new RangeError(`${name} must be greater than zero.`);
  return value;
}

export function sum(values) {
  if (!Array.isArray(values)) throw new TypeError('values must be an array.');
  return values.reduce((total, value, index) => total + assertFiniteNumber(value, `values[${index}]`), 0);
}

export function mean(values) {
  if (!Array.isArray(values) || values.length === 0) throw new RangeError('mean requires a non-empty array.');
  return sum(values) / values.length;
}

export function standardDeviation(values, { sample = false } = {}) {
  if (!Array.isArray(values) || values.length === 0) throw new RangeError('standardDeviation requires a non-empty array.');
  if (sample && values.length < 2) throw new RangeError('Sample standard deviation requires at least two values.');
  const average = mean(values);
  const squaredDifferences = values.map((value, index) => (assertFiniteNumber(value, `values[${index}]`) - average) ** 2);
  return Math.sqrt(sum(squaredDifferences) / (values.length - (sample ? 1 : 0)));
}

export function percentageChange(current, previous) {
  assertFiniteNumber(current, 'current');
  assertFiniteNumber(previous, 'previous');
  if (previous === 0) throw new RangeError('previous cannot be zero for percentageChange.');
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function safeDivide(numerator, denominator, { fallback = null } = {}) {
  assertFiniteNumber(numerator, 'numerator');
  assertFiniteNumber(denominator, 'denominator');
  if (denominator === 0) return fallback;
  return numerator / denominator;
}

export function clamp(value, minimum, maximum) {
  assertFiniteNumber(value, 'value');
  assertFiniteNumber(minimum, 'minimum');
  assertFiniteNumber(maximum, 'maximum');
  if (minimum > maximum) throw new RangeError('minimum cannot exceed maximum.');
  return Math.min(maximum, Math.max(minimum, value));
}

export function roundToPrecision(value, decimalPlaces) {
  assertFiniteNumber(value, 'value');
  if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > 15) {
    throw new RangeError('decimalPlaces must be an integer from 0 to 15.');
  }
  const factor = 10 ** decimalPlaces;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

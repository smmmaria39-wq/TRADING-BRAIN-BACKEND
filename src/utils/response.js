// ===============================================
// File: src/utils/response.js
// Purpose: Build consistent API response envelopes without exposing internal errors.
// ===============================================

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function successResponse(data, { message = 'OK', meta = null, requestId = null } = {}) {
  if (data === undefined) throw new TypeError('success response data must be provided.');
  return { success: true, message, data, ...(isRecord(meta) ? { meta } : {}), ...(requestId ? { requestId: String(requestId) } : {}) };
}

export function errorResponse(code, message, { details = null, requestId = null } = {}) {
  if (typeof code !== 'string' || !code.trim()) throw new TypeError('error code is required.');
  if (typeof message !== 'string' || !message.trim()) throw new TypeError('error message is required.');
  return { success: false, error: { code: code.trim(), message: message.trim(), ...(isRecord(details) ? { details } : {}) }, ...(requestId ? { requestId: String(requestId) } : {}) };
}

export function fromError(error, { requestId = null, exposeMessage = false } = {}) {
  const safeMessage = exposeMessage && error instanceof Error ? error.message : 'An unexpected error occurred.';
  return errorResponse('INTERNAL_ERROR', safeMessage, { requestId });
}

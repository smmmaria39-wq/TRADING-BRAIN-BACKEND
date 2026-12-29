
// ===============================================
// File: src/api/middleware/connector-auth.js
// Purpose: Authenticate MT5 connector requests.
// ===============================================

import { timingSafeEqual } from 'node:crypto';
import { environment } from '../../config/environment.js';

// Timing-safe secret comparison.
function equal(a, b) {
  const supplied = Buffer.from(String(a ?? ''), 'utf8');
  const expected = Buffer.from(String(b ?? ''), 'utf8');

  return (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  );
}

export default function connectorAuth(req, res, next) {
  // Use the same normalized configuration as the backend.
  const expected = environment.connectorApiSecret;

  const supplied = req.get('X-Connector-Secret');

  // Validate connector secret.
  if (
    !expected ||
    !supplied ||
    !equal(supplied, expected)
  ) {
    return res.status(401).json({
      success: false,
      error: {
        code: 'CONNECTOR_UNAUTHORIZED',
        message: 'Connector authentication failed.'
      }
    });
  }

  // Validate connector identity.
  const id = req.get('X-Connector-ID');

  if (!id || id.length > 128 || !id.trim()) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'CONNECTOR_ID_REQUIRED',
        message: 'A valid connector ID is required.'
      }
    });
  }

  req.auth = {
    type: 'connector',
    id: id.trim()
  };

  next();
}


 // ===============================================
 // File: src/api/middleware/connector-auth.js
 // Purpose: Authenticate MT5 connector requests.
 // Version: 1.2
 // ===============================================

import { timingSafeEqual } from 'node:crypto';
import { environment } from '../../config/environment.js';

// ===============================================
// TIMING-SAFE SECRET COMPARISON
// ===============================================

function equal(a, b) {
  const supplied = Buffer.from(String(a ?? ''), 'utf8');
  const expected = Buffer.from(String(b ?? ''), 'utf8');

  if (supplied.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(supplied, expected);
}

// ===============================================
// CONNECTOR AUTHENTICATION MIDDLEWARE
// ===============================================

export default function connectorAuth(req, res, next) {
  try {
    // Read normalized backend configuration.
    const expected = String(
      environment.connectorApiSecret ?? ''
    ).trim();

    // Read connector authentication headers.
    const supplied = String(
      req.get('X-Connector-Secret') ?? ''
    );

    const connectorId = String(
      req.get('X-Connector-ID') ?? ''
    ).trim();

    // =============================================
    // SAFE AUTHENTICATION DIAGNOSTICS
    // =============================================

    const secretMatches =
      expected.length > 0 &&
      supplied.length > 0 &&
      equal(supplied, expected);

    console.log('[TRADING_BRAIN][CONNECTOR_AUTH]', {
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl,
      expectedSecretConfigured: expected.length > 0,
      suppliedSecretReceived: supplied.length > 0,
      expectedSecretLength: expected.length,
      suppliedSecretLength: supplied.length,
      secretMatches,
      connectorIdReceived: connectorId.length > 0,
      connectorId
    });

    // =============================================
    // VALIDATE CONNECTOR SECRET
    // =============================================

    if (!secretMatches) {
      console.warn(
        '[TRADING_BRAIN][CONNECTOR_AUTH] Authentication rejected.'
      );

      return res.status(401).json({
        success: false,
        error: {
          code: 'CONNECTOR_UNAUTHORIZED',
          message: 'Connector authentication failed.'
        }
      });
    }

    // =============================================
    // VALIDATE CONNECTOR ID
    // =============================================

    if (
      !connectorId ||
      connectorId.length > 128
    ) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'CONNECTOR_ID_REQUIRED',
          message: 'A valid connector ID is required.'
        }
      });
    }

    // =============================================
    // SET AUTHENTICATED CONNECTOR CONTEXT
    // =============================================

    req.auth = {
      type: 'connector',
      id: connectorId
    };

    console.log(
      '[TRADING_BRAIN][CONNECTOR_AUTH] Connector authenticated:',
      connectorId
    );

    return next();

  } catch (error) {
    console.error(
      '[TRADING_BRAIN][CONNECTOR_AUTH] Middleware error:',
      error.message
    );

    return res.status(500).json({
      success: false,
      error: {
        code: 'CONNECTOR_AUTH_ERROR',
        message: 'Connector authentication could not be completed.'
      }
    });
  }
}

// ===============================================
// File: src/api/middleware/dashboard-auth.js
// Purpose: Verify dashboard sessions through the authentication service.
// ===============================================

export default async function dashboardAuth(req, res, next) {
  try {
    const authorization = req.headers.authorization;
    const token =
      typeof authorization === 'string' && authorization.startsWith('Bearer ')
        ? authorization.slice(7)
        : req.cookies?.dashboard_session;

    if (!token) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'DASHBOARD_AUTH_REQUIRED',
          message: 'Dashboard authentication required.'
        }
      });
    }

    const service = req.app?.locals?.services?.authentication;

    if (typeof service?.verifyDashboardSession !== 'function') {
      throw Object.assign(
        new Error('Dashboard session verifier is unavailable.'),
        { status: 503, code: 'DASHBOARD_AUTH_UNAVAILABLE' }
      );
    }

    const identity = await service.verifyDashboardSession(token);

    // The authentication service returns { valid, subject, expiresAt }.
    // A result object alone is not proof of a valid session.
    if (identity?.valid !== true || typeof identity.subject !== 'string' || !identity.subject.trim()) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_SESSION',
          message: 'Session is invalid or expired.'
        }
      });
    }

    req.auth = {
      type: 'dashboard',
      id: identity.subject,
      permissions: Array.isArray(identity.permissions)
        ? identity.permissions
        : []
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

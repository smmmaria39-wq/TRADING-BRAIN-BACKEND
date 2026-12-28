// ===============================================
// File: src/api/routes/auth.routes.js
// Purpose: Dashboard login, logout and current-session endpoints.
// ===============================================

import { Router } from 'express';
import { authRateLimiter } from '../middleware/rate-limiter.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { asyncHandler } from '../middleware/authentication.js';

const router = Router();
const COOKIE_NAME = 'dashboard_session';

function cookieOptions(req) {
  const production = req.app.get('env') === 'production';
  return {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    path: '/api/v1'
  };
}

router.post('/login', authRateLimiter, asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_CREDENTIALS_FORMAT', message: 'Enter your username and password.' }
    });
  }

  const service = req.app?.locals?.services?.authentication;
  if (typeof service?.authenticateDashboard !== 'function') {
    return res.status(503).json({
      success: false,
      error: { code: 'DASHBOARD_AUTH_UNAVAILABLE', message: 'Dashboard authentication is unavailable.' }
    });
  }

  const result = await service.authenticateDashboard({ username: username.trim(), password });
  if (!result?.authenticated || !result.session) {
    return res.status(401).json({
      success: false,
      error: { code: 'INVALID_LOGIN', message: 'Username or password is incorrect.' }
    });
  }

  res.cookie(COOKIE_NAME, result.session, {
    ...cookieOptions(req),
    maxAge: req.app.locals.dashboardSessionLifetimeMs
  });

  return res.status(200).json({
    success: true,
    data: { username: username.trim() }
  });
}));

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions(req));
  return res.status(200).json({ success: true, data: { loggedOut: true } });
});

router.get('/me', dashboardAuth, (req, res) => {
  return res.status(200).json({
    success: true,
    data: { username: req.auth.id }
  });
});

export default router;

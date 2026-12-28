// ===============================================
// File: src/api/routes/settings.routes.js
// Purpose: Define authenticated, versioned settings API endpoints.
// ===============================================
import { Router } from 'express';
import * as c from '../controllers/settings.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { requireJsonBody } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/',dashboardAuth,asyncHandler(c.getSettings));
router.patch('/',dashboardAuth,requireJsonBody,asyncHandler(c.updateSettings));
export default router;

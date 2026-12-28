// ===============================================
// File: src/api/routes/analytics.routes.js
// Purpose: Define authenticated, versioned analytics API endpoints.
// ===============================================
import { Router } from 'express';
import { getAnalytics } from '../controllers/analytics.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/',dashboardAuth,asyncHandler(getAnalytics));
export default router;

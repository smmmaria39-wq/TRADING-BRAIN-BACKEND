// ===============================================
// File: src/api/routes/dashboard.routes.js
// Purpose: Define authenticated, versioned dashboard API endpoints.
// ===============================================
import { Router } from 'express';
import { getOverview } from '../controllers/dashboard.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/overview',dashboardAuth,asyncHandler(getOverview));
export default router;

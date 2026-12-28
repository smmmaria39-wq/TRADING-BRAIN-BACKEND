// ===============================================
// File: src/api/routes/trades.routes.js
// Purpose: Define authenticated, versioned trades API endpoints.
// ===============================================
import { Router } from 'express';
import { listTrades } from '../controllers/trades.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { validateQueryLimit } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/',dashboardAuth,validateQueryLimit,asyncHandler(listTrades));
export default router;

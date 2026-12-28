// ===============================================
// File: src/api/routes/decisions.routes.js
// Purpose: Define authenticated, versioned decisions API endpoints.
// ===============================================
import { Router } from 'express';
import { listDecisions } from '../controllers/decisions.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { validateQueryLimit } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/',dashboardAuth,validateQueryLimit,asyncHandler(listDecisions));
export default router;

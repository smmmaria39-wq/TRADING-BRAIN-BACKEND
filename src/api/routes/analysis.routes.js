// ===============================================
// File: src/api/routes/analysis.routes.js
// Purpose: Define authenticated, versioned analysis API endpoints.
// ===============================================
import { Router } from 'express';
import { getSymbolAnalysis } from '../controllers/analysis.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { validateSymbolParam } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/:symbol',dashboardAuth,validateSymbolParam,asyncHandler(getSymbolAnalysis));
export default router;

// ===============================================
// File: src/api/routes/decisions.routes.js
// Purpose: Define dashboard and connector-authenticated decisions API endpoints.
// ===============================================
import { Router } from 'express';
import { listDecisions, getPendingDecisions, acknowledgeDecision } from '../controllers/decisions.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import connectorAuth from '../middleware/connector-auth.js';
import { validateQueryLimit, requireJsonBody } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router = Router();
router.get('/pending', connectorAuth, asyncHandler(getPendingDecisions));
router.post('/acknowledge', connectorAuth, requireJsonBody, asyncHandler(acknowledgeDecision));
router.get('/', dashboardAuth, validateQueryLimit, asyncHandler(listDecisions));
export default router;

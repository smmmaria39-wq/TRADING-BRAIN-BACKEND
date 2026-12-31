// ===============================================
// File: src/api/routes/connector.routes.js
// Purpose: Authenticated connector endpoints for account state and command lifecycle.
// ===============================================
import { Router } from 'express';
import * as c from '../controllers/connector.controller.js';
import connectorAuth from '../middleware/connector-auth.js';
import { requireJsonBody } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router = Router();
router.post('/register', connectorAuth, requireJsonBody, asyncHandler(c.register));
router.post('/heartbeat', connectorAuth, requireJsonBody, asyncHandler(c.heartbeat));
router.post('/account/snapshot', connectorAuth, requireJsonBody, asyncHandler(c.accountSnapshot));
router.post('/symbols/metadata', connectorAuth, requireJsonBody, asyncHandler(c.symbolMetadata));
router.post('/commands/claim', connectorAuth, requireJsonBody, asyncHandler(c.claimCommand));
router.post('/commands/:commandId/acknowledgement', connectorAuth, requireJsonBody, asyncHandler(c.acknowledgeCommand));
router.post('/commands/:commandId/result', connectorAuth, requireJsonBody, asyncHandler(c.executionResult));
router.post('/reconciliation', connectorAuth, requireJsonBody, asyncHandler(c.reconciliationSnapshot));

export default router;

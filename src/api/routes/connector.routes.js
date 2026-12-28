// ===============================================
// File: src/api/routes/connector.routes.js
// Purpose: Define authenticated, versioned connector API endpoints.
// ===============================================
import { Router } from 'express';
import * as c from '../controllers/connector.controller.js';
import connectorAuth from '../middleware/connector-auth.js';
import { requireJsonBody } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.post('/register',connectorAuth,requireJsonBody,asyncHandler(c.register));
router.post('/heartbeat',connectorAuth,requireJsonBody,asyncHandler(c.heartbeat));

export default router;

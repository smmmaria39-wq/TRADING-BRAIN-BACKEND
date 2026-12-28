// ===============================================
// File: src/api/routes/health.routes.js
// Purpose: Define authenticated, versioned health API endpoints.
// ===============================================
import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/',asyncHandler(getHealth));
export default router;

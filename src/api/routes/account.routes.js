// ===============================================
// File: src/api/routes/account.routes.js
// Purpose: Define authenticated, versioned account API endpoints.
// ===============================================
import { Router } from 'express';
import { getVirtualAccount } from '../controllers/account.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.get('/',dashboardAuth,asyncHandler(getVirtualAccount));
export default router;

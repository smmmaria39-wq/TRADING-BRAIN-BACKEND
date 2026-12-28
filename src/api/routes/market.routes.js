// ===============================================
// File: src/api/routes/market.routes.js
// Purpose: Define authenticated, versioned market API endpoints.
// ===============================================
import { Router } from 'express';
import { listCandles } from '../controllers/market.controller.js';
import { ingestCandles } from '../controllers/connector.controller.js';
import connectorAuth from '../middleware/connector-auth.js';
import { requireJsonBody } from '../middleware/validation.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import { validateSymbolParam,validateTimeframeParam,validateQueryLimit } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router=Router();
router.post('/candles',connectorAuth,requireJsonBody,asyncHandler(ingestCandles));
router.get('/:symbol/:timeframe',dashboardAuth,validateSymbolParam,validateTimeframeParam,validateQueryLimit,asyncHandler(listCandles));
export default router;

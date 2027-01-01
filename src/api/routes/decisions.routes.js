// ===============================================
// File: src/api/routes/decisions.routes.js
// Purpose: Define authenticated and validated decision inspection endpoints.
// ===============================================
import { Router } from 'express';
import { listDecisions, getPendingDecisions, acknowledgeDecision } from '../controllers/decisions.controller.js';
import dashboardAuth from '../middleware/dashboard-auth.js';
import connectorAuth from '../middleware/connector-auth.js';
import { validateQueryLimit, requireJsonBody } from '../middleware/validation.js';
import { asyncHandler } from '../middleware/authentication.js';

const router = Router();
const validateModeQuery = (req, res, next) => {
  const mode = String(req.query.mode || 'PAPER').toUpperCase();
  if (!['PAPER', 'DEMO', 'LIVE'].includes(mode)) return res.status(400).json({ success: false, error: { code: 'INVALID_MODE', message: 'mode must be PAPER, DEMO or LIVE.' } });
  req.query.mode = mode;
  next();
};
const validateSymbolQuery = (req, res, next) => {
  if (req.query.symbol !== undefined) {
    const symbol = String(req.query.symbol).toUpperCase();
    if (!/^[A-Z0-9._-]{1,32}$/.test(symbol)) return res.status(400).json({ success: false, error: { code: 'INVALID_SYMBOL', message: 'symbol is invalid.' } });
    req.query.symbol = symbol;
  }
  next();
};
const validateAcknowledgementBody = (req, res, next) => {
  const body = req.body || {};
  if (typeof body.symbol !== 'string' || !/^[A-Za-z0-9._-]{1,32}$/.test(body.symbol) || typeof body.decisionId !== 'string' || !body.decisionId.trim() || body.decisionId.length > 128) {
    return res.status(400).json({ success: false, error: { code: 'INVALID_ACKNOWLEDGEMENT', message: 'A valid symbol and decisionId are required.' } });
  }
  if (body.status !== undefined && !['RECEIVED', 'REJECTED'].includes(String(body.status).toUpperCase())) {
    return res.status(400).json({ success: false, error: { code: 'INVALID_ACKNOWLEDGEMENT_STATUS', message: 'status must be RECEIVED or REJECTED.' } });
  }
  if (body.mode !== undefined && String(body.mode).toUpperCase() !== 'PAPER') {
    return res.status(403).json({ success: false, error: { code: 'SIMULATION_ONLY', message: 'Decision acknowledgements are restricted to PAPER simulation.' } });
  }
  next();
};

router.get('/pending', connectorAuth, validateModeQuery, validateSymbolQuery, validateQueryLimit, asyncHandler(getPendingDecisions));
router.post('/acknowledge', connectorAuth, requireJsonBody, validateAcknowledgementBody, asyncHandler(acknowledgeDecision));
router.get('/', dashboardAuth, validateModeQuery, validateSymbolQuery, validateQueryLimit, asyncHandler(listDecisions));

export default router;

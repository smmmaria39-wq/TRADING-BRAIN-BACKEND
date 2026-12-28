// ===============================================
// File: src/api/middleware/validation.js
// Purpose: Reusable request validation for symbols, timeframes and JSON bodies.
// ===============================================
const symbols=new Set(['EURUSD','GBPUSD','XAUUSD']),timeframes=new Set(['M5','M15']);
export function validateSymbolParam(req,res,next){const symbol=String(req.params.symbol??'').toUpperCase();if(!symbols.has(symbol))return res.status(400).json({success:false,error:{code:'INVALID_SYMBOL',message:'Unsupported symbol.'}});req.params.symbol=symbol;next();}
export function validateTimeframeParam(req,res,next){const tf=String(req.params.timeframe??'').toUpperCase();if(!timeframes.has(tf))return res.status(400).json({success:false,error:{code:'INVALID_TIMEFRAME',message:'Unsupported timeframe.'}});req.params.timeframe=tf;next();}
export function requireJsonBody(req,res,next){if(!req.is('application/json'))return res.status(415).json({success:false,error:{code:'JSON_REQUIRED',message:'Content-Type application/json is required.'}});if(!req.body||typeof req.body!=='object'||Array.isArray(req.body))return res.status(400).json({success:false,error:{code:'INVALID_BODY',message:'A JSON object body is required.'}});next();}
export function validateQueryLimit(req,res,next){const n=req.query.limit===undefined?100:Number(req.query.limit);if(!Number.isInteger(n)||n<1||n>500)return res.status(400).json({success:false,error:{code:'INVALID_LIMIT',message:'limit must be an integer from 1 to 500.'}});req.query.limit=String(n);next();}

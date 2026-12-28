// ===============================================
// File: src/api/middleware/authentication.js
// Purpose: Shared authentication middleware and request identity helpers.
// ===============================================
export function requireIdentity(req,res,next){if(req.auth?.type&&req.auth?.id)return next();return res.status(401).json({success:false,error:{code:'UNAUTHENTICATED',message:'Authentication is required.'}});}
export function asyncHandler(fn){return (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
export function getServices(req){const services=req.app?.locals?.services;if(!services)throw Object.assign(new Error('Application services are not configured.'),{status:503,code:'SERVICES_UNAVAILABLE'});return services;}

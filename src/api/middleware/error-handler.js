// ===============================================
// File: src/api/middleware/error-handler.js
// Purpose: Return consistent safe API errors and keep private diagnostics in server logs.
// ===============================================
export function notFoundHandler(req,res){res.status(404).json({success:false,error:{code:'NOT_FOUND',message:'The requested API resource was not found.'}});}
export default function errorHandler(error,req,res,next){if(res.headersSent)return next(error);const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:500;const code=typeof error.code==='string'?error.code:'INTERNAL_ERROR';req.log?.error?.({err:error,requestId:req.id??req.headers['x-request-id']},'API request failed');if(!req.log)console.error({code,status,message:error.message,requestId:req.id??null});res.status(status).json({success:false,error:{code,message:status>=500?'An unexpected server error occurred.':(error.publicMessage??error.message??'Request failed.'),requestId:req.id??req.headers['x-request-id']??null}});}

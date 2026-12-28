// ===============================================
// File: src/api/controllers/analysis.controller.js
// Purpose: Handle analysis API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function getSymbolAnalysis(req,res) {
  const service=getServices(req).analysis;
  if(!service?.getSymbolAnalysis) throw Object.assign(new Error('analysis.getSymbolAnalysis service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.getSymbolAnalysis({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {getSymbolAnalysis};

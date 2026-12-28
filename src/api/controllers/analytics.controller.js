// ===============================================
// File: src/api/controllers/analytics.controller.js
// Purpose: Handle analytics API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function getAnalytics(req,res) {
  const service=getServices(req).analytics;
  if(!service?.getAnalytics) throw Object.assign(new Error('analytics.getAnalytics service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.getAnalytics({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {getAnalytics};

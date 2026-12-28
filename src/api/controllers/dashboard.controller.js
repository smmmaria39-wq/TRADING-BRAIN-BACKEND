// ===============================================
// File: src/api/controllers/dashboard.controller.js
// Purpose: Handle dashboard API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function getOverview(req,res) {
  const service=getServices(req).dashboard;
  if(!service?.getOverview) throw Object.assign(new Error('dashboard.getOverview service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.getOverview({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {getOverview};

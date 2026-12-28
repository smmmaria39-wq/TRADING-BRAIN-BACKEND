// ===============================================
// File: src/api/controllers/health.controller.js
// Purpose: Handle health API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function getHealth(req,res) {
  const service=getServices(req).health;
  if(!service?.getHealth) throw Object.assign(new Error('health.getHealth service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.getHealth({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {getHealth};

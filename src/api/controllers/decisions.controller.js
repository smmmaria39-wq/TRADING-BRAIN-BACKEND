// ===============================================
// File: src/api/controllers/decisions.controller.js
// Purpose: Handle decisions API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function listDecisions(req,res) {
  const service=getServices(req).decisions;
  if(!service?.listDecisions) throw Object.assign(new Error('decisions.listDecisions service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.listDecisions({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {listDecisions};

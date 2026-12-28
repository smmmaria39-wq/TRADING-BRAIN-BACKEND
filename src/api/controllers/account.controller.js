// ===============================================
// File: src/api/controllers/account.controller.js
// Purpose: Handle account API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function getVirtualAccount(req,res) {
  const service=getServices(req).account;
  if(!service?.getVirtualAccount) throw Object.assign(new Error('account.getVirtualAccount service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.getVirtualAccount({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {getVirtualAccount};

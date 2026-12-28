// ===============================================
// File: src/api/controllers/trades.controller.js
// Purpose: Handle trades API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function listTrades(req,res) {
  const service=getServices(req).trades;
  if(!service?.listTrades) throw Object.assign(new Error('trades.listTrades service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.listTrades({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {listTrades};

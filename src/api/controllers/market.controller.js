// ===============================================
// File: src/api/controllers/market.controller.js
// Purpose: Handle market API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function listCandles(req,res) {
  const service=getServices(req).market;
  if(!service?.listCandles) throw Object.assign(new Error('market.listCandles service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.listCandles({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {listCandles};

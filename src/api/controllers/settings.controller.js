// ===============================================
// File: src/api/controllers/settings.controller.js
// Purpose: Handle settings API requests and delegate business logic to backend services.
// ===============================================
import { getServices } from '../middleware/authentication.js';
import { randomUUID } from 'node:crypto';

export async function getSettings(req,res) {
  const service=getServices(req).settings;
  if(!service?.getSettings) throw Object.assign(new Error('settings.getSettings service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.getSettings({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export async function updateSettings(req,res) {
  const service=getServices(req).settings;
  if(!service?.updateSettings) throw Object.assign(new Error('settings.updateSettings service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});
  const data=await service.updateSettings({params:req.params,query:req.query,body:req.body,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});
  return res.status(200).json({success:true,data});
}

export default {getSettings, updateSettings};

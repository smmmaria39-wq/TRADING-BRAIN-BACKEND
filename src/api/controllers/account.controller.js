// Dashboard endpoint for the isolated PAPER virtual account.
import {getServices} from '../middleware/authentication.js';
import {randomUUID} from 'node:crypto';
export async function getVirtualAccount(req,res){const service=getServices(req).account;if(typeof service?.getVirtualAccount!=='function')throw Object.assign(new Error('account.getVirtualAccount service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});const data=await service.getVirtualAccount({params:req.params,query:req.query,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});if(data?.mode&&data.mode!=='PAPER')throw Object.assign(new Error('Non-PAPER account data is not available.'),{status:500,code:'ACCOUNT_MODE_MISMATCH'});return res.status(200).json({success:true,data:data??null,mode:'PAPER'});}
export default {getVirtualAccount};

// Dashboard overview endpoint with explicit PAPER mode metadata.
import {getServices} from '../middleware/authentication.js';
import {randomUUID} from 'node:crypto';
export async function getOverview(req,res){const service=getServices(req).dashboard;if(typeof service?.getOverview!=='function')throw Object.assign(new Error('dashboard.getOverview service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});const data=await service.getOverview({params:req.params,query:req.query,identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});if(!data||typeof data!=='object')throw Object.assign(new Error('Dashboard overview is unavailable.'),{status:503,code:'DASHBOARD_DATA_UNAVAILABLE'});return res.status(200).json({success:true,data:{...data,mode:'PAPER'}});}
export default {getOverview};

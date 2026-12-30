// Dashboard endpoint for decision history, including NO_CANDIDATE rejection reasons.
import {getServices} from '../middleware/authentication.js';
import {randomUUID} from 'node:crypto';
export async function listDecisions(req,res){const service=getServices(req).decisions;if(typeof service?.listDecisions!=='function')throw Object.assign(new Error('decisions.listDecisions service operation is not configured.'),{status:503,code:'SERVICE_OPERATION_UNAVAILABLE'});const limit=Number(req.query.limit??100);if(!Number.isInteger(limit)||limit<1||limit>500)throw Object.assign(new Error('limit must be between 1 and 500.'),{status:400,code:'INVALID_LIMIT'});const data=await service.listDecisions({params:req.params,query:{...req.query,limit},identity:req.auth??null,requestId:req.id??req.headers['x-request-id']??randomUUID()});return res.status(200).json({success:true,data:Array.isArray(data)?data:[],count:Array.isArray(data)?data.length:0});}
export default {listDecisions};

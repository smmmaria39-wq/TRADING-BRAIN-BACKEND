// ===============================================
// File: src/api/middleware/connector-auth.js
// Purpose: Authenticate connector requests using timing-safe shared-secret verification.
// ===============================================
import { timingSafeEqual } from 'node:crypto';
function equal(a,b){const x=Buffer.from(String(a??'')),y=Buffer.from(String(b??''));return x.length===y.length&&timingSafeEqual(x,y);}
export default function connectorAuth(req,res,next){const supplied=req.get('x-connector-secret');const expected=process.env.CONNECTOR_API_SECRET;if(!expected||!supplied||!equal(supplied,expected))return res.status(401).json({success:false,error:{code:'CONNECTOR_UNAUTHORIZED',message:'Connector authentication failed.'}});const id=req.get('x-connector-id');if(!id||id.length>128)return res.status(400).json({success:false,error:{code:'CONNECTOR_ID_REQUIRED',message:'A valid connector ID is required.'}});req.auth={type:'connector',id};next();}

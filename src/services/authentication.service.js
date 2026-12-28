// ===============================================
// File: src/services/authentication.service.js
// Purpose: Create and verify signed dashboard sessions and timing-safe connector credentials.
// ===============================================

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const safeEqual=(a,b)=>{const x=Buffer.from(String(a));const y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);};
export class AuthenticationService {
  constructor({ sessionSecret, sessionLifetimeMs, connectorSecret, dashboardCredentialVerifier, clock=()=>Date.now() }={}) {
    if(typeof sessionSecret!=='string'||sessionSecret.length<32) throw new Error('A sessionSecret of at least 32 characters must be injected.');
    if(!Number.isFinite(sessionLifetimeMs)||sessionLifetimeMs<=0) throw new Error('sessionLifetimeMs must be explicitly configured.');
    if(typeof connectorSecret!=='string'||!connectorSecret) throw new Error('connectorSecret must be injected.');
    this.secret=sessionSecret;this.lifetime=sessionLifetimeMs;this.connectorSecret=connectorSecret;this.dashboardCredentialVerifier=dashboardCredentialVerifier;this.clock=clock;
  }
  async authenticateDashboard(credentials) { if(typeof this.dashboardCredentialVerifier!=='function')throw new Error('A dashboardCredentialVerifier must be injected; password-hash format is not assumed.');const subject=await this.dashboardCredentialVerifier(credentials);if(typeof subject!=='string'||!subject.trim())return {authenticated:false};return {authenticated:true,session:this.createDashboardSession(subject)}; }
  createDashboardSession(subject) { if(typeof subject!=='string'||!subject.trim())throw new Error('Session subject is required.'); const payload=Buffer.from(JSON.stringify({sub:subject,iat:this.clock(),exp:this.clock()+this.lifetime,nonce:randomBytes(12).toString('hex')})).toString('base64url'); const signature=createHmac('sha256',this.secret).update(payload).digest('base64url'); return `${payload}.${signature}`; }
  verifyDashboardSession(token) { if(typeof token!=='string')return {valid:false,reason:'MALFORMED'};const [payload,signature,...extra]=token.split('.');if(!payload||!signature||extra.length)return {valid:false,reason:'MALFORMED'};const expected=createHmac('sha256',this.secret).update(payload).digest('base64url');if(!safeEqual(signature,expected))return {valid:false,reason:'INVALID_SIGNATURE'};try{const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));if(!data.sub||!Number.isFinite(data.exp)||data.exp<=this.clock())return {valid:false,reason:'EXPIRED'};return {valid:true,subject:data.sub,expiresAt:new Date(data.exp).toISOString()};}catch{return {valid:false,reason:'MALFORMED'};} }
  verifyConnectorSecret(candidate) { return typeof candidate==='string'&&safeEqual(candidate,this.connectorSecret); }
}
export default AuthenticationService;

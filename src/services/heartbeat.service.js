// ===============================================
// File: src/services/heartbeat.service.js
// Purpose: Persist connector heartbeats and evaluate connector freshness using an explicit age limit.
// ===============================================

import { databaseService } from '../database/database.service.js';
import { DB_PATHS } from '../database/database.schema.js';

export class HeartbeatService {
  constructor({ connectorRepository, maxAgeMs, database=databaseService }={}) { if(!connectorRepository)throw new TypeError('connectorRepository is required.');if(!Number.isFinite(maxAgeMs)||maxAgeMs<=0)throw new Error('maxAgeMs must be explicitly configured.');this.repository=connectorRepository;this.maxAgeMs=maxAgeMs;this.database=database; }
  async record(connectorId,{version,terminalStatus='UNKNOWN'}={}) { const now=new Date().toISOString();const current=await this.repository.getConnector(connectorId);if(!current)throw new Error('Connector must be registered before heartbeat.');const next={...current,connectorId,lastHeartbeatAt:now,version:version||current.version,terminalStatus};await this.repository.saveConnector(connectorId,next);return {connectorId,state:'ONLINE',lastHeartbeatAt:now}; }
  async inspect(connectorId,now=Date.now()) { const item=await this.repository.getConnector(connectorId);const at=Date.parse(item?.lastHeartbeatAt||'');const ageMs=Number.isFinite(at)?Math.max(0,now-at):null;return {connectorId,online:ageMs!==null&&ageMs<=this.maxAgeMs,ageMs,lastHeartbeatAt:item?.lastHeartbeatAt||null}; }
  async recordServiceHeartbeat(serviceName,metadata={}) { if(!/^[a-z0-9_-]+$/i.test(serviceName))throw new Error('Invalid service name.');const record={serviceName,at:new Date().toISOString(),metadata,mode:'PAPER'};await this.database.transaction(DB_PATHS.systemStatus,current=>({...((current&&typeof current==='object')?current:{}),serviceHeartbeats:{...((current?.serviceHeartbeats&&typeof current.serviceHeartbeats==='object')?current.serviceHeartbeats:{}),[serviceName]:record}}));return record; }
}
export default HeartbeatService;

// ===============================================
// File: src/services/notification.service.js
// Purpose: Persist dashboard notifications for connector, pause, readiness and simulation events.
// ===============================================

import { databaseService } from '../database/database.service.js';

const TYPES=new Set(['CONNECTOR_OFFLINE','SYSTEM_PAUSED','SYSTEM_NOT_READY','SIMULATION_EVENT','RISK_BLOCK','SYSTEM_ERROR']);
export class NotificationService {
  constructor({ database=databaseService }={}) { this.database=database; }
  async create({type,title,message,severity='INFO',metadata={}}={}) { if(!TYPES.has(type))throw new Error('Unsupported notification type.');if(!title||!message)throw new Error('Notification title and message are required.');const item={type,title:String(title),message:String(message),severity,metadata,mode:'PAPER',read:false,createdAt:new Date().toISOString()};const result=await this.database.push('notifications',item);return {notificationId:result.key,...item}; }
  connectorOffline(connectorId) { return this.create({type:'CONNECTOR_OFFLINE',title:'Connector offline',message:'A market-data connector heartbeat is stale.',metadata:{connectorId}}); }
  systemPaused(reason) { return this.create({type:'SYSTEM_PAUSED',title:'Simulation paused',message:String(reason),severity:'WARNING'}); }
  riskBlocked(reasons,metadata={}) { return this.create({type:'RISK_BLOCK',title:'Paper simulation blocked',message:'A configured safety or risk gate blocked the simulation event.',severity:'WARNING',metadata:{reasons,...metadata}}); }
}
export const notificationService=new NotificationService();
export default notificationService;

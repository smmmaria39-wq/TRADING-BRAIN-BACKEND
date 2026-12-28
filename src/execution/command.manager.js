// ===============================================
// File: src/execution/command.manager.js
// Purpose: Create connector-facing status/data protocol messages and internal simulation events only.
// ===============================================

import { randomUUID } from 'node:crypto';
import { validateCommand } from './command.validator.js';
export class CommandManager {
  constructor({repository,clock=()=>Date.now()}={}){if(!repository?.saveCommand)throw new TypeError('CommandManager requires repository.saveCommand.');this.repository=repository;this.clock=clock;}
  async create({connectorId,type,payload={},ttlMs=60000,correlationId=null}){
    if(!Number.isInteger(ttlMs)||ttlMs<1000)throw new RangeError('ttlMs must be at least 1000 milliseconds.');
    const now=this.clock();const command={schemaVersion:1,commandId:randomUUID(),connectorId,type,payload,correlationId,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+ttlMs).toISOString(),status:'PENDING'};
    const check=validateCommand(command,{now});if(!check.valid)throw new Error(`Invalid command: ${check.errors.join(' ')}`);
    await this.repository.saveCommand(connectorId,command.commandId,command);return command;
  }
}
export default CommandManager;

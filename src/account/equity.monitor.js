// ===============================================
// File: src/account/equity.monitor.js
// Purpose: Calculates virtual equity including open simulated P&L
// ===============================================

import { assertValidAccount } from './account.validator.js';

export class EquityMonitor {
 constructor() {
  this.account = null;
  this.openPositions = new Map();
 }
 
 initialize(account) {
  assertValidAccount(account);
  
  this.account = structuredClone(account);
  this.openPositions.clear();
  
  return this.getSnapshot();
 }
 
 ensureInitialized() {
  if (!this.account) {
   throw new Error('Equity monitor has not been initialized.');
  }
 }
 
 updatePosition(positionId, unrealizedPnl) {
  this.ensureInitialized();
  
  if (typeof positionId !== 'string' || !positionId.trim()) {
   throw new Error('A valid virtual position ID is required.');
  }
  
  if (
   typeof unrealizedPnl !== 'number' ||
   !Number.isFinite(unrealizedPnl)
  ) {
   throw new Error('Unrealized P&L must be a finite number.');
  }
  
  this.openPositions.set(positionId, unrealizedPnl);
  
  return this.recalculate();
 }
 
 removePosition(positionId) {
  this.ensureInitialized();
  
  this.openPositions.delete(positionId);
  
  return this.recalculate();
 }
 
 replacePositions(positions) {
  this.ensureInitialized();
  
  if (!Array.isArray(positions)) {
   throw new Error('Positions must be provided as an array.');
  }
  
  const nextPositions = new Map();
  
  for (const position of positions) {
   if (
    !position ||
    (position.mode && position.mode !== 'PAPER') ||
    typeof position.positionId !== 'string' ||
    !position.positionId.trim() ||
    typeof position.unrealizedPnl !== 'number' ||
    !Number.isFinite(position.unrealizedPnl)
   ) {
    throw new Error('Invalid virtual position supplied.');
   }
   
   if (nextPositions.has(position.positionId)) throw new Error('Duplicate virtual position ID supplied.');
   nextPositions.set(position.positionId, position.unrealizedPnl);
  }
  
  this.openPositions = nextPositions;
  
  return this.recalculate();
 }
 
 recalculate() {
  this.ensureInitialized();
  
  let unrealizedPnl = 0;
  
  for (const value of this.openPositions.values()) {
   unrealizedPnl += value;
  }
  
  this.account.unrealizedPnl = unrealizedPnl;
  this.account.equity = this.account.balance + unrealizedPnl;
  this.account.updatedAt = new Date().toISOString();
  
  return this.getSnapshot();
 }
 
 getSnapshot() {
  this.ensureInitialized();
  
  return {
   accountId: this.account.accountId,
   currency: this.account.currency,
   balance: this.account.balance,
   equity: this.account.equity,
   realizedPnl: this.account.realizedPnl,
   unrealizedPnl: this.account.unrealizedPnl,
   openPositionsCount: this.openPositions.size,
   updatedAt: this.account.updatedAt
  };
 }
}

export default EquityMonitor;
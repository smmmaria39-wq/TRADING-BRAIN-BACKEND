// ===============================================
// File: src/account/balance.monitor.js
// Purpose: Tracks virtual cash balance and realized P&L
// ===============================================

import { assertValidAccount } from './account.validator.js';

const EPSILON = 0.000001;

export class BalanceMonitor {
 constructor() {
  this.account = null;
 }
 
 initialize(account) {
  assertValidAccount(account);
  
  this.account = structuredClone(account);
  
  return this.getSnapshot();
 }
 
 ensureInitialized() {
  if (!this.account) {
   throw new Error('Balance monitor has not been initialized.');
  }
 }
 
 applyRealizedPnl(amount, metadata = {}) {
  this.ensureInitialized();
  if (metadata.mode && metadata.mode !== 'PAPER') throw new Error('Only PAPER ledger transactions are accepted.');
  
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
   throw new Error('Realized P&L must be a finite number.');
  }
  
  const nextBalance = this.account.balance + amount;
  if (!Number.isFinite(nextBalance)) throw new Error('Realized P&L would produce an invalid virtual balance.');
  
  if (nextBalance < -EPSILON) {
   throw new Error('Insufficient virtual balance.');
  }
  
  this.account.balance = Math.max(0, nextBalance);
  this.account.realizedPnl += amount;
  this.account.updatedAt = new Date().toISOString();
  
  const snapshot = this.getSnapshot();
  
  return {
   ...snapshot,
   transaction: {
    amount,
    type: amount >= 0 ? 'PROFIT' : 'LOSS',
    reference: metadata.reference ?? null,
    timestamp: this.account.updatedAt
   }
  };
 }
 
 setInitialBalance(amount) {
  this.ensureInitialized();
  
  if (
   typeof amount !== 'number' ||
   !Number.isFinite(amount) ||
   amount < 0
  ) {
   throw new Error('Initial balance must be a non-negative finite number.');
  }
  
  if (this.account.realizedPnl !== 0) {
   throw new Error('Initial balance cannot be changed after realized P&L exists.');
  }
  
  this.account.initialBalance = amount;
  this.account.balance = amount;
  this.account.equity = amount;
  this.account.updatedAt = new Date().toISOString();
  
  return this.getSnapshot();
 }
 
 getSnapshot() {
  this.ensureInitialized();
  
  return {
   accountId: this.account.accountId,
   currency: this.account.currency,
   initialBalance: this.account.initialBalance,
   balance: this.account.balance,
   realizedPnl: this.account.realizedPnl,
   updatedAt: this.account.updatedAt
  };
 }
}

export default BalanceMonitor;
// ===============================================
// File: src/account/account.manager.js
// Purpose: Coordinates virtual account snapshots
// ===============================================

import BalanceMonitor from './balance.monitor.js';
import EquityMonitor from './equity.monitor.js';

import {
 assertValidAccount,
 validateAccountMetadata
} from './account.validator.js';

export class AccountManager {
 constructor({
  repository = null,
  initialBalance = null,
  currency = null
 } = {}) {
  this.repository = repository;
  this.initialBalance = initialBalance;
  this.currency = currency;
  
  this.balanceMonitor = new BalanceMonitor();
  this.equityMonitor = new EquityMonitor();
  
  this.account = null;
 }
 
 async initialize() {
  let account = null;
  
  if (this.repository) {
   if (typeof this.repository.getVirtualAccount !== 'function') {
    throw new Error(
     'Account repository must implement getVirtualAccount().'
    );
   }
   
   account = await this.repository.getVirtualAccount();
  }
  
  if (!account) {
   if (
    typeof this.initialBalance !== 'number' ||
    !Number.isFinite(this.initialBalance) ||
    this.initialBalance < 0
   ) {
    throw new Error(
     'A valid PAPER initial balance must be configured.'
    );
   }
   
   if (
    typeof this.currency !== 'string' ||
    !this.currency.trim()
   ) {
    throw new Error('Virtual account currency must be configured.');
   }
   
   const now = new Date().toISOString();
   
   account = {
    accountId: 'virtual',
    currency: this.currency,
    initialBalance: this.initialBalance,
    balance: this.initialBalance,
    equity: this.initialBalance,
    realizedPnl: 0,
    unrealizedPnl: 0,
    createdAt: now,
    updatedAt: now
   };
   
   if (this.repository) {
    if (
     typeof this.repository.createVirtualAccount !== 'function'
    ) {
     throw new Error(
      'Account repository must implement createVirtualAccount().'
     );
    }
    
    await this.repository.createVirtualAccount(account);
   }
  }
  
  if (account.mode && account.mode !== 'PAPER') throw new Error('Account manager refuses a non-PAPER account snapshot.');
  account = { ...account, mode: 'PAPER' };
  assertValidAccount(account);
  
  this.account = structuredClone(account);
  
  this.balanceMonitor.initialize(this.account);
  this.equityMonitor.initialize(this.account);
  
  return this.getSnapshot();
 }
 
 ensureInitialized() {
  if (!this.account) {
   throw new Error('Account manager has not been initialized.');
  }
 }
 
 async recordRealizedPnl(amount, metadata = {}) {
  this.ensureInitialized();
  
  const previous = this.balanceMonitor.getSnapshot();
  
  const result = this.balanceMonitor.applyRealizedPnl(
   amount,
   metadata
  );
  
  const nextAccount = {
   ...this.account,
   ...result,
   equity: result.balance + this.account.unrealizedPnl,
   updatedAt: new Date().toISOString()
  };
  
  assertValidAccount(nextAccount);
  
  try {
   await this.persist(nextAccount);
  } catch (error) {
   this.balanceMonitor.initialize(this.account);
   this.equityMonitor.initialize(this.account);
   throw error;
  }
  
  this.account = nextAccount;
  
  this.equityMonitor.initialize(this.account);
  
  return {
   account: this.getSnapshot(),
   transaction: result.transaction,
   previousBalance: previous.balance
  };
 }
 
 async updateOpenPositions(positions) {
  this.ensureInitialized();
  
  const previousAccount = structuredClone(this.account);
  const equity = this.equityMonitor.replacePositions(positions);
  
  const nextAccount = {
   ...this.account,
   unrealizedPnl: equity.unrealizedPnl,
   equity: equity.equity,
   updatedAt: equity.updatedAt
  };
  
  assertValidAccount(nextAccount);
  
  try { await this.persist(nextAccount); }
  catch (error) { this.account = previousAccount; this.equityMonitor.initialize(previousAccount); throw error; }
  
  this.account = nextAccount;
  this.balanceMonitor.initialize(this.account);
  
  return this.getSnapshot();
 }
 
 async updateVirtualAccountMetadata(metadata) {
  this.ensureInitialized();
  
  const validation = validateAccountMetadata({
   accountId: metadata.accountId ?? this.account.accountId,
   currency: metadata.currency ?? this.account.currency
  });
  
  if (!validation.valid) {
   throw new Error(validation.errors.join('; '));
  }
  
  const nextAccount = {
   ...this.account,
   accountId: metadata.accountId ?? this.account.accountId,
   currency: metadata.currency ?? this.account.currency,
   updatedAt: new Date().toISOString()
  };
  
  assertValidAccount(nextAccount);
  
  await this.persist(nextAccount);
  
  this.account = nextAccount;
  this.balanceMonitor.initialize(this.account);
  this.equityMonitor.initialize(this.account);
  
  return this.getSnapshot();
 }
 
 async persist(account) {
  if (!this.repository) return;
  
  if (typeof this.repository.saveVirtualAccount !== 'function') {
   throw new Error(
    'Account repository must implement saveVirtualAccount().'
   );
  }
  
  await this.repository.saveVirtualAccount(account);
 }
 
 getSnapshot() {
  this.ensureInitialized();
  
  return {
   ...structuredClone(this.account),
   mode: 'PAPER',
   balanceMetrics: this.balanceMonitor.getSnapshot(),
   equityMetrics: this.equityMonitor.getSnapshot()
  };
 }
}

export default AccountManager;

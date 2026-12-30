// ===============================================
// File: tests/account/account.test.js
// Purpose: Verify virtual account validation, balance updates and equity aggregation.
// ===============================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAccount } from '../../src/account/account.validator.js';
import { BalanceMonitor } from '../../src/account/balance.monitor.js';
import { EquityMonitor } from '../../src/account/equity.monitor.js';
import { AccountManager } from '../../src/account/account.manager.js';

const accountFixture = () => {
  const now = new Date().toISOString();
  return { accountId: 'virtual', currency: 'USD', initialBalance: 1000, balance: 1000, equity: 1000, realizedPnl: 0, unrealizedPnl: 0, createdAt: now, updatedAt: now };
};

test('account validator accepts a reconciled virtual account', () => {
  assert.equal(validateAccount(accountFixture()).valid, true);
});

test('account validator rejects inconsistent balance and equity arithmetic', () => {
  const invalidBalance = { ...accountFixture(), balance: 999 };
  assert.equal(validateAccount(invalidBalance).valid, false);
  const invalidEquity = { ...accountFixture(), equity: 999 };
  assert.equal(validateAccount(invalidEquity).valid, false);
});

test('balance monitor records realized P&L without allowing negative virtual cash', () => {
  const monitor = new BalanceMonitor();
  monitor.initialize(accountFixture());
  const result = monitor.applyRealizedPnl(50, { reference: 'test-profit' });
  assert.equal(result.balance, 1050);
  assert.equal(result.realizedPnl, 50);
  assert.equal(result.transaction.reference, 'test-profit');
  assert.throws(() => monitor.applyRealizedPnl(-1100), /Insufficient virtual balance/);
});

test('equity monitor aggregates open-position unrealized P&L', () => {
  const monitor = new EquityMonitor();
  monitor.initialize(accountFixture());
  const result = monitor.replacePositions([{ positionId: 'p1', unrealizedPnl: -20 }, { positionId: 'p2', unrealizedPnl: 5 }]);
  assert.equal(result.unrealizedPnl, -15);
  assert.equal(result.equity, 985);
  assert.equal(result.openPositionsCount, 2);
  assert.throws(() => monitor.replacePositions([{ positionId: 'bad', unrealizedPnl: '5' }]), /Invalid virtual position/);
});


test('account manager initializes and persists a separate 10 USD virtual account', async () => {
  let stored = null;
  const repository = {
    async getVirtualAccount() { return stored; },
    async createVirtualAccount(account) { stored = structuredClone(account); },
    async saveVirtualAccount(account) { stored = structuredClone(account); }
  };
  const manager = new AccountManager({ repository, initialBalance: 10, currency: 'USD' });
  const account = await manager.initialize();
  assert.equal(account.mode, 'PAPER');
  assert.equal(account.balance, 10);
  assert.equal(account.equity, 10);
  assert.equal(stored.accountId, 'virtual');
});

test('account manager rejects a persisted non-PAPER account during recovery', async () => {
  const manager=new AccountManager({repository:{async getVirtualAccount(){return {...accountFixture(),mode:'LIVE'};}},initialBalance:10,currency:'USD'});
  await assert.rejects(manager.initialize(),/non-PAPER/);
});

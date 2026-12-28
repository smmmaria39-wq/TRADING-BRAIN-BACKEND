// ===============================================
// File: src/simulation/virtual-account.js
// Purpose: Maintain virtual cash, equity and realized/unrealized simulated P&L independently of broker accounts.
// ===============================================


export class VirtualAccount {
  constructor({ initialBalance, repository }={}) { if(!Number.isFinite(initialBalance)||initialBalance<=0)throw new Error('initialBalance must be explicitly configured and positive.');this.initialBalance=initialBalance;this.repository=repository;this.state=null; }
  async initialize() { const saved=await this.repository?.getVirtualAccount?.();this.state=saved||{mode:'PAPER',balance:this.initialBalance,equity:this.initialBalance,realizedPnl:0,unrealizedPnl:0,peakEquity:this.initialBalance,createdAt:new Date().toISOString()};await this.persist();return this.snapshot(); }
  snapshot() { if(!this.state)throw new Error('Virtual account is not initialized.');return structuredClone(this.state); }
  async applyRealizedPnl(amount) { this.#ready();if(!Number.isFinite(amount))throw new TypeError('P&L must be finite.');this.state.realizedPnl+=amount;this.state.balance+=amount;this.state.equity=this.state.balance+this.state.unrealizedPnl;this.state.peakEquity=Math.max(this.state.peakEquity,this.state.equity);await this.persist();return this.snapshot(); }
  async setUnrealizedPnl(amount) { this.#ready();if(!Number.isFinite(amount))throw new TypeError('Unrealized P&L must be finite.');this.state.unrealizedPnl=amount;this.state.equity=this.state.balance+amount;this.state.peakEquity=Math.max(this.state.peakEquity,this.state.equity);await this.persist();return this.snapshot(); }
  async persist() { this.#ready();this.state.updatedAt=new Date().toISOString();this.state.mode='PAPER';if(this.repository?.saveVirtualAccount)await this.repository.saveVirtualAccount(this.state); }
  #ready(){if(!this.state)throw new Error('Virtual account is not initialized.');}
}
export default VirtualAccount;

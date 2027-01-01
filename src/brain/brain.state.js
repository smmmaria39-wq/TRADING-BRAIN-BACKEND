// ===============================================
// File: src/brain/brain.state.js
// Purpose: Tracks runtime state and last processed candle
// ===============================================

const VALID_STATES = ['STOPPED', 'STARTING', 'RUNNING', 'PAUSED', 'DEGRADED', 'BLOCKED'];

export class BrainState {
 constructor() {
  this.status = 'STOPPED';
  this.readiness = { ready: false, reason: 'STOPPED', blockers: ['STOPPED'] };
  this.enabled = false;
  this.paused = false;
  
  this.pauseReason = null;
  this.lastProcessedCandles = new Map();
  this.processing = new Map();
  this.lastProcessedPairs = new Map();
  
  this.lastAnalysisAt = null;
  this.lastError = null;
  this.startedAt = null;
  
  this.analysisCycleCount = 0;
 }
 
 setMode(mode) {
  const normalized = String(mode || '').trim().toUpperCase();
  if (!['PAPER', 'DEMO', 'LIVE'].includes(normalized)) throw new Error(`Invalid brain mode: ${mode}`);
  this.mode = normalized;
  return this.getSnapshot();
 }

 setReadiness(readiness = {}) {
  const blockers = Array.isArray(readiness.blockers) ? [...new Set(readiness.blockers.map(String))] : [];
  this.readiness = { ...readiness, ready: readiness.ready === true, reason: readiness.reason || blockers[0] || null, blockers, checkedAt: new Date().toISOString() };
  if (!this.readiness.ready && this.status === 'RUNNING') this.status = 'BLOCKED';
  if (this.readiness.ready && this.status === 'BLOCKED') this.status = 'STOPPED';
  return this.getSnapshot();
 }

 setStatus(status) {
  if (!VALID_STATES.includes(status)) {
   throw new Error(`Invalid brain status: ${status}`);
  }
  
  this.status = status;
  return this.getSnapshot();
 }
 
 start() {
  this.enabled = true;
  this.paused = false;
  this.pauseReason = null;
  this.status = 'RUNNING';
  this.startedAt = new Date().toISOString();
  
  return this.getSnapshot();
 }
 
 pause(reason = 'Manual pause') {
  this.paused = true;
  this.pauseReason = reason;
  this.status = 'PAUSED';
  
  return this.getSnapshot();
 }
 
 resume() {
  if (!this.enabled) {
   throw new Error('Brain must be enabled before resuming.');
  }
  
  this.paused = false;
  this.pauseReason = null;
  this.status = 'RUNNING';
  
  return this.getSnapshot();
 }
 
 stop(reason = 'Manual stop') {
  this.enabled = false;
  this.paused = false;
  this.pauseReason = reason;
  this.status = 'STOPPED';
  this.readiness = { ready: false, reason: 'STOPPED', blockers: ['STOPPED'] };
  
  return this.getSnapshot();
 }
 
 beginProcessing(symbol, key) {
  if (!symbol || !key) throw new Error('Symbol and processing key are required.');
  if (this.processing.has(symbol)) return false;
  this.processing.set(symbol, { key, startedAt: new Date().toISOString() });
  return true;
 }

 endProcessing(symbol) { return this.processing.delete(symbol); }

 markPairProcessed(symbol, m5CandleId, m15CandleId) {
  if (!symbol || !m5CandleId || !m15CandleId) throw new Error('Symbol and both candle IDs are required.');
  const value = { m5CandleId, m15CandleId, processedAt: new Date().toISOString() };
  this.lastProcessedPairs.set(symbol, value);
  if (this.lastProcessedPairs.size > 1000) this.lastProcessedPairs.delete(this.lastProcessedPairs.keys().next().value);
  return value;
 }

 hasProcessedPair(symbol, m5CandleId, m15CandleId) {
  const previous = this.lastProcessedPairs.get(symbol);
  return previous?.m5CandleId === m5CandleId && previous?.m15CandleId === m15CandleId;
 }

 markCandleProcessed(symbol, timeframe, candleId) {
  if (!symbol || !timeframe || !candleId) {
   throw new Error('Symbol, timeframe and candle ID are required.');
  }
  
  const key = `${symbol}:${timeframe}`;
  
  this.lastProcessedCandles.set(key, { candleId, processedAt: new Date().toISOString() });
  if (this.lastProcessedCandles.size > 2000) this.lastProcessedCandles.delete(this.lastProcessedCandles.keys().next().value);
  
  return this.getLastProcessedCandle(symbol, timeframe);
 }
 
 getLastProcessedCandle(symbol, timeframe) {
  return this.lastProcessedCandles.get(
   `${symbol}:${timeframe}`
  ) ?? null;
 }
 
 hasProcessedCandle(symbol, timeframe, candleId) {
  const previous = this.getLastProcessedCandle(
   symbol,
   timeframe
  );
  
  return previous?.candleId === candleId;
 }
 
 recordAnalysis() {
  this.lastAnalysisAt = new Date().toISOString();
  this.analysisCycleCount += 1;
  this.lastError = null;
  
  return this.getSnapshot();
 }
 
 recordError(error) {
  this.lastError = {
   message: error?.message ?? 'Unknown analysis error',
   code: error?.code ?? 'BRAIN_ERROR',
   timestamp: new Date().toISOString()
  };
  
  return this.getSnapshot();
 }
 
 getSnapshot() {
  return {
   status: this.status,
   mode: this.mode,
   readiness: this.readiness,
   enabled: this.enabled,
   paused: this.paused,
   pauseReason: this.pauseReason,
   startedAt: this.startedAt,
   lastAnalysisAt: this.lastAnalysisAt,
   lastError: this.lastError,
   analysisCycleCount: this.analysisCycleCount,
   lastProcessedCandles: Object.fromEntries(this.lastProcessedCandles),
   lastProcessedPairs: Object.fromEntries(this.lastProcessedPairs),
   processing: Object.fromEntries(this.processing)
  };
 }
}

export default BrainState;
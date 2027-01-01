// ===============================================
// File: src/services/market-analysis.service.js
// Purpose: Build and persist descriptive PAPER-mode market analysis
//          from validated MT5 M5/M15 candle history.
// ===============================================

import { calculateEMA } from '../indicators/ema.js';
import { calculateRSI } from '../indicators/rsi.js';
import { calculateMACD } from '../indicators/macd.js';
import { calculateATR } from '../indicators/atr.js';
import { calculateADX } from '../indicators/adx.js';
import { createHash } from 'node:crypto';
import { environment } from '../config/environment.js';

function latestCompleted(candles) {
  const now = Date.now();
  return candles.filter(candle =>
    candle?.completed === true &&
    Number.isFinite(Date.parse(candle.closeTime)) &&
    Date.parse(candle.closeTime) <= now
  );
}

function analyzeSeries(symbol, timeframe, candles) {
  const rows = latestCompleted(candles);
  const minimum = 60;

  if (rows.length < minimum) {
    return {
      status: 'INSUFFICIENT_DATA',
      symbol,
      timeframe,
      availableCandles: rows.length,
      requiredCandles: minimum,
      sourceTimestamp: rows.at(-1)?.closeTime || rows.at(-1)?.timestamp || null,
      evaluatedAt: new Date().toISOString(),
      mode: environment.defaultMode
    };
  }

  const closes = rows.map(item => Number(item.close));
  const latest = rows.at(-1);
  const ema20 = calculateEMA(closes, 20);
  const ema50 = calculateEMA(closes, 50);
  const rsi14 = calculateRSI(closes, 14, 'WILDER');
  const macd = calculateMACD(closes, 12, 26, 9);
  const atr14 = calculateATR(rows, 14);
  const adx14 = calculateADX(rows, 14);

  let trend = 'RANGE';
  if (ema20 > ema50 && latest.close > ema20) trend = 'UPTREND';
  else if (ema20 < ema50 && latest.close < ema20) trend = 'DOWNTREND';

  let momentum = 'NEUTRAL';
  if (macd.histogram > 0 && rsi14 > 50) momentum = 'POSITIVE';
  else if (macd.histogram < 0 && rsi14 < 50) momentum = 'NEGATIVE';

  return {
    status: 'READY',
    mode: environment.defaultMode,
    symbol,
    timeframe,
    candleId: latest.candleId,
    openTime: latest.openTime,
    closeTime: latest.closeTime,
    latestClose: Number(latest.close),
    indicators: {
      ema20,
      ema50,
      rsi14,
      macd: {
        line: macd.macd,
        signal: macd.signal,
        histogram: macd.histogram
      },
      atr14,
      adx14
    },
    marketContext: {
      trend,
      momentum,
      trendStrength: adx14?.adx ?? null
    },
    candlesAnalyzed: rows.length,
    sourceTimestamp: latest.closeTime || latest.timestamp,
    evaluatedAt: new Date().toISOString()
  };
}

export class MarketAnalysisService {
  constructor({ marketDataRepository, analysisRepository, decisionsRepository, brainEngine = null } = {}) {
    if (!marketDataRepository || !analysisRepository || !decisionsRepository) {
      throw new TypeError('Market data, analysis and decisions repositories are required.');
    }

    this.market = marketDataRepository;
    this.analysis = analysisRepository;
    this.decisions = decisionsRepository;
    this.brain = brainEngine;
    this.inFlight = new Map();
  }

  async processSymbol(symbol) {
    const normalizedSymbol = String(symbol || '').toUpperCase();
    if (!['EURUSD', 'GBPUSD', 'XAUUSD'].includes(normalizedSymbol)) {
      throw new Error('Unsupported analysis symbol.');
    }

    if (this.inFlight.has(normalizedSymbol)) {
      return this.inFlight.get(normalizedSymbol);
    }

    const task = this.runSymbolAnalysis(normalizedSymbol);
    this.inFlight.set(normalizedSymbol, task);

    try {
      return await task;
    } finally {
      this.inFlight.delete(normalizedSymbol);
    }
  }

  async runSymbolAnalysis(symbol) {
    const [m5Rows, m15Rows] = await Promise.all([
      this.market.getCandles(symbol, 'M5', 500),
      this.market.getCandles(symbol, 'M15', 500)
    ]);

    const m5 = latestCompleted(m5Rows);
    if (!m5.length) {
      return { status: 'WAITING_FOR_M5', symbol, mode: environment.defaultMode };
    }

    const latestM5 = m5.at(-1);
    const evaluationClose = Date.parse(latestM5.closeTime);
    const alignedM15 = latestCompleted(m15Rows).filter(
      candle => Date.parse(candle.closeTime) <= evaluationClose
    );

    const m5Analysis = analyzeSeries(symbol, 'M5', m5);
    const m15Analysis = analyzeSeries(symbol, 'M15', alignedM15);

    if (m5Analysis.status === 'READY') {
      await this.analysis.saveAnalysis(
        symbol, 'M5', m5Analysis.candleId, m5Analysis
      );
    }

    if (m15Analysis.status === 'READY') {
      await this.analysis.saveAnalysis(
        symbol, 'M15', m15Analysis.candleId, m15Analysis
      );
    }

    if (m5Analysis.status !== 'READY' || m15Analysis.status !== 'READY') {
      return {
        status: 'INSUFFICIENT_HISTORY',
        symbol,
        M5: m5Analysis.status,
        M15: m15Analysis.status,
        mode: environment.defaultMode
      };
    }

    const decisionId = createHash('sha256')
      .update([symbol, m5Analysis.candleId, m15Analysis.candleId].join(':'))
      .digest('hex');

    let brainResult = null;
    if (this.brain && typeof this.brain.processClosedM5Candle === 'function') {
      brainResult = await this.brain.processClosedM5Candle({
        symbol,
        candleId: latestM5.candleId
      });
    }

    let decision = brainResult?.decision || null;
    if (!decision) {
      decision = {
        decisionId,
        symbol,
        status: 'NO_CANDIDATE',
        outcome: 'ANALYSIS_ONLY',
        direction: 'NONE',
        timeframeAgreement: false,
        timeframes: {
          M5: { direction: 'NONE', trend: m5Analysis.marketContext.trend, candleId: m5Analysis.candleId },
          M15: { direction: 'NONE', trend: m15Analysis.marketContext.trend, candleId: m15Analysis.candleId }
        },
        confidence: null,
        reason: brainResult?.reason || (this.brain ? 'BRAIN_DECISION_NOT_PRODUCED' : 'BRAIN_ENGINE_NOT_CONFIGURED'),
        rejectionReasons: [brainResult?.reason || (this.brain ? 'BRAIN_DECISION_NOT_PRODUCED' : 'BRAIN_ENGINE_NOT_CONFIGURED')],
        configVersion: '1.0',
        executionMode: environment.defaultMode,
        createdAt: new Date().toISOString(),
        mode: environment.defaultMode
      };
    }

    // BrainEngine/DecisionCoordinator normally persist their own decisions.
    // This fallback is idempotent and only writes when no record exists.
    const persisted = await this.decisions.getDecision?.(symbol, decision.decisionId || decisionId);
    if (!persisted) await this.decisions.saveDecision(decision);

    return {
      status: 'COMPLETED',
      symbol,
      decisionId: decision.decisionId || decisionId,
      analysis: { M5: m5Analysis, M15: m15Analysis },
      brainResult,
      decision,
      mode: environment.defaultMode,
      processedAt: new Date().toISOString()
    };
  }

  async getSymbolAnalysis({ params = {}, query = {} } = {}) {
    const symbol = String(params.symbol || query.symbol || '').toUpperCase();
    if (!['EURUSD', 'GBPUSD', 'XAUUSD'].includes(symbol)) {
      throw new Error('A supported symbol is required.');
    }

    const [m5, m15] = await Promise.all([
      this.analysis.listAnalysis(symbol, 'M5', 100),
      this.analysis.listAnalysis(symbol, 'M15', 100)
    ]);

    return {
      symbol,
      mode: environment.defaultMode,
      M5: m5,
      M15: m15,
      latest: {
        M5: m5.at(-1) || null,
        M15: m15.at(-1) || null
      },
      timestamp: new Date().toISOString()
    };
  }
}

export default MarketAnalysisService;

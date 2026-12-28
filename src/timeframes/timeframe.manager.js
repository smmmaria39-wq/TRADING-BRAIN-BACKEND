// ===============================================
// File: src/timeframes/timeframe.manager.js
// Purpose: Validate and load completed M5/M15 history.
// ===============================================

import {
  REQUIRED_TIMEFRAMES,
  isSupportedTimeframe
} from '../constants/timeframes.js';

import {
  isSupportedInstrument
} from '../constants/instruments.js';

import {
  selectCompletedCandles,
  parseUtcTimestamp
} from '../utils/date-time.js';

export class TimeframeManager {
  constructor({
    timeframes = REQUIRED_TIMEFRAMES,
    minimumCandles,
    marketDataRepository
  } = {}) {
    
    if (
      !Array.isArray(timeframes) ||
      timeframes.length !== 2 ||
      !timeframes.includes('M5') ||
      !timeframes.includes('M15')
    ) {
      throw new Error(
        'Timeframe configuration must include M5 and M15.'
      );
    }
    
    if (!minimumCandles || typeof minimumCandles !== 'object') {
      throw new Error(
        'minimumCandles must be explicitly configured.'
      );
    }
    
    for (const timeframe of timeframes) {
      if (!isSupportedTimeframe(timeframe)) {
        throw new Error(`Unsupported timeframe: ${timeframe}`);
      }
      
      if (
        !Number.isInteger(minimumCandles[timeframe]) ||
        minimumCandles[timeframe] < 1
      ) {
        throw new Error(
          `minimumCandles.${timeframe} must be a positive integer.`
        );
      }
    }
    
    this.timeframes = Object.freeze([...timeframes]);
    
    this.minimumCandles = Object.freeze({
      ...minimumCandles
    });
    
    this.market = marketDataRepository ?? null;
  }
  
  validateHistory({
    symbol,
    timeframe,
    candles,
    now = Date.now()
  } = {}) {
    
    const normalizedSymbol = String(symbol ?? '').toUpperCase();
    
    if (!isSupportedInstrument(normalizedSymbol)) {
      throw new Error('Unsupported symbol.');
    }
    
    if (!this.timeframes.includes(timeframe)) {
      throw new RangeError(
        `Timeframe ${timeframe} is not enabled.`
      );
    }
    
    const evaluationTime = parseUtcTimestamp(now, 'now');
    
    let completed;
    
    try {
      completed = selectCompletedCandles(
        candles,
        timeframe,
        evaluationTime
      );
    } catch (error) {
      return {
        valid: false,
        reason: 'INVALID_CANDLE_HISTORY',
        symbol: normalizedSymbol,
        timeframe,
        errors: [error.message],
        candles: []
      };
    }
    
    const required = this.minimumCandles[timeframe];
    
    if (completed.length < required) {
      return {
        valid: false,
        reason: 'INSUFFICIENT_COMPLETED_CANDLES',
        symbol: normalizedSymbol,
        timeframe,
        required,
        available: completed.length,
        candles: completed
      };
    }
    
    return {
      valid: true,
      symbol: normalizedSymbol,
      timeframe,
      required,
      available: completed.length,
      candles: completed,
      latestCandle: completed.at(-1)
    };
  }
  
  loadAnalysisHistory({
    symbol,
    timeframe,
    candles,
    now = Date.now()
  } = {}) {
    
    const result = this.validateHistory({
      symbol,
      timeframe,
      candles,
      now
    });
    
    return {
      ...result,
      status: result.valid ? 'READY' : 'NOT_READY'
    };
  }
  
  /**
   * Load both timeframes from the existing repository.
   *
   * M15 history is restricted to candles completed
   * no later than the M5 evaluation timestamp.
   */
  async loadCombinedHistory({
    symbol,
    candleId,
    now = Date.now()
  } = {}) {
    
    if (!this.market?.getCandles) {
      throw new Error(
        'Market-data repository is required.'
      );
    }
    
    if (!symbol || !candleId) {
      throw new Error(
        'Symbol and M5 candle ID are required.'
      );
    }
    
    const normalizedSymbol = String(symbol).toUpperCase();
    const evaluationTime = parseUtcTimestamp(now, 'now');
    
    if (!isSupportedInstrument(normalizedSymbol)) {
      throw new Error('Unsupported symbol.');
    }
    
    const [m5Candles, m15Candles] = await Promise.all([
      this.market.getCandles(
        normalizedSymbol,
        'M5',
        this.minimumCandles.M5
      ),
      
      this.market.getCandles(
        normalizedSymbol,
        'M15',
        this.minimumCandles.M15
      )
    ]);
    
    const m5 = this.loadAnalysisHistory({
      symbol: normalizedSymbol,
      timeframe: 'M5',
      candles: m5Candles,
      now: evaluationTime
    });
    
    if (!m5.valid) {
      return {
        valid: false,
        reason: m5.reason,
        timeframe: 'M5',
        details: m5
      };
    }
    
    if (m5.latestCandle.candleId !== candleId) {
      return {
        valid: false,
        reason: 'M5_TRIGGER_CANDLE_MISMATCH'
      };
    }
    
    const m5CloseTime = parseUtcTimestamp(
      m5.latestCandle.closeTime,
      'M5 closeTime'
    );
    
    if (m5CloseTime > evaluationTime) {
      return {
        valid: false,
        reason: 'M5_CANDLE_NOT_COMPLETED'
      };
    }
    
    const m15 = this.loadAnalysisHistory({
      symbol: normalizedSymbol,
      timeframe: 'M15',
      candles: m15Candles,
      now: m5CloseTime
    });
    
    if (!m15.valid) {
      return {
        valid: false,
        reason: m15.reason,
        timeframe: 'M15',
        details: m15
      };
    }
    
    return {
      valid: true,
      symbol: normalizedSymbol,
      evaluationTime: m5CloseTime,
      
      history: {
        M5: m5.candles,
        M15: m15.candles
      },
      
      latest: {
        M5: m5.latestCandle,
        M15: m15.latestCandle
      }
    };
  }
}

export default TimeframeManager;
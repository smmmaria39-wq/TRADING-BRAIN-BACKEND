// ===============================================
// File: src/timeframes/m5.engine.js
// Purpose: Analyse validated completed M5 candles.
// ===============================================

import { TimeframeManager } from './timeframe.manager.js';

import { toUtcIso } from '../utils/date-time.js';

export class M5Engine {
  constructor({
    analyser,
    timeframeManager
  } = {}) {

    if (typeof analyser !== 'function') {
      throw new TypeError(
        'M5 analyser must be injected.'
      );
    }

    if (!(timeframeManager instanceof TimeframeManager)) {
      throw new TypeError(
        'A configured TimeframeManager is required.'
      );
    }

    this.analyser = analyser;
    this.timeframeManager = timeframeManager;
  }

  async analyze({
    symbol,
    candles,
    now = Date.now(),
    context = {}
  } = {}) {

    const history = this.timeframeManager.loadAnalysisHistory({
      symbol,
      timeframe: 'M5',
      candles,
      now
    });

    if (!history.valid) {
      return {
        status: 'NO_CANDIDATE',
        reason: history.reason,
        timeframe: 'M5',
        symbol: history.symbol,
        evaluatedAt: toUtcIso(now)
      };
    }

    const latestCandle = history.latestCandle;

    const analysis = await this.analyser({
      symbol: history.symbol,
      timeframe: 'M5',
      candles: history.candles,
      latestCandle,
      now,
      context
    });

    if (
      !analysis ||
      typeof analysis !== 'object' ||
      Array.isArray(analysis)
    ) {
      throw new TypeError(
        'M5 analyser must return an analysis object.'
      );
    }

    return {
      ...analysis,
      symbol: history.symbol,
      timeframe: 'M5',

      sourceCandleId:
        latestCandle.candleId ?? latestCandle.id ?? null,

      sourceTimestamp: latestCandle.timestamp,
      evaluatedAt: toUtcIso(now)
    };
  }
}

export default M5Engine;
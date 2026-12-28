// ===============================================
// File: src/timeframes/m15.engine.js
// Purpose: Analyse validated completed M15 candles.
// ===============================================

import { TimeframeManager } from './timeframe.manager.js';

import { toUtcIso } from '../utils/date-time.js';

export class M15Engine {
  constructor({
    analyser,
    timeframeManager
  } = {}) {

    if (typeof analyser !== 'function') {
      throw new TypeError(
        'M15 analyser must be injected.'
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
      timeframe: 'M15',
      candles,
      now
    });

    if (!history.valid) {
      return {
        status: 'NO_CANDIDATE',
        reason: history.reason,
        timeframe: 'M15',
        symbol: history.symbol,
        evaluatedAt: toUtcIso(now)
      };
    }

    const latestCandle = history.latestCandle;

    const analysis = await this.analyser({
      symbol: history.symbol,
      timeframe: 'M15',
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
        'M15 analyser must return an analysis object.'
      );
    }

    return {
      ...analysis,
      symbol: history.symbol,
      timeframe: 'M15',

      sourceCandleId:
        latestCandle.candleId ?? latestCandle.id ?? null,

      sourceTimestamp: latestCandle.timestamp,
      evaluatedAt: toUtcIso(now)
    };
  }
}

export default M15Engine;
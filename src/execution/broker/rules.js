// ===============================================
// File: src/execution/broker/rules.js
// Purpose: The BUY / SELL / NO TRADE rule for broker modes.
// ===============================================
import { calculateEMA } from '../../indicators/ema.js';
import { calculateRSI } from '../../indicators/rsi.js';
import { calculateMACD } from '../../indicators/macd.js';
import { calculateATR } from '../../indicators/atr.js';
import { calculateADX } from '../../indicators/adx.js';

export const RULES = Object.freeze({
  version: 'broker-rules-1',
  minimumAdx: 20,
  stopAtrMultiple: 1.5,
  rewardMultiple: 2,
  maxSpreadFractionOfStop: 0.2,
  maxDriftFractionOfStop: 0.25
});

export function indicatorsFor(candles) {
  const closes = candles.map(item => Number(item.close));
  return {
    close: closes.at(-1),
    ema20: calculateEMA(closes, 20),
    ema50: calculateEMA(closes, 50),
    rsi14: calculateRSI(closes, 14, 'WILDER'),
    macdHistogram: calculateMACD(closes, 12, 26, 9)?.histogram,
    atr14: calculateATR(candles, 14),
    adx14: calculateADX(candles, 14)?.adx
  };
}

export function directionOf(i) {
  if (![i.close, i.ema20, i.ema50, i.rsi14, i.macdHistogram, i.atr14, i.adx14].every(Number.isFinite)) return null;
  if (i.adx14 < RULES.minimumAdx) return null;
  if (i.ema20 > i.ema50 && i.close > i.ema20 && i.macdHistogram > 0 && i.rsi14 > 50) return 'BUY';
  if (i.ema20 < i.ema50 && i.close < i.ema20 && i.macdHistogram < 0 && i.rsi14 < 50) return 'SELL';
  return null;
}

/** Both timeframes must agree. Stop distance comes from the M5 ATR. */
export function decide(m5, m15) {
  const a = directionOf(m5);
  const b = directionOf(m15);
  if (!a || !b) return { direction: null, reasons: [!a && 'M5_RULES_NOT_MET', !b && 'M15_RULES_NOT_MET'].filter(Boolean) };
  if (a !== b) return { direction: null, reasons: ['TIMEFRAME_DIRECTION_DISAGREEMENT'] };
  const stopDistance = m5.atr14 * RULES.stopAtrMultiple;
  if (!(stopDistance > 0)) return { direction: null, reasons: ['ATR_UNAVAILABLE'] };
  return { direction: a, reasons: [], stopDistance, takeProfitDistance: stopDistance * RULES.rewardMultiple };
}

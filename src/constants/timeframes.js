// ===============================================
// File: src/constants/timeframes.js
// Purpose: Canonical timeframe names and candle durations.
// ===============================================
export const TIMEFRAMES = Object.freeze({ M5: 'M5', M15: 'M15' });
export const TIMEFRAME_SECONDS = Object.freeze({ M5: 300, M15: 900 });
export const REQUIRED_TIMEFRAMES = Object.freeze(['M5', 'M15']);
export const isSupportedTimeframe = (value) => Object.hasOwn(TIMEFRAME_SECONDS, value);

// ===============================================
// File: src/analysis/price-action/candlestick.patterns.js
// Purpose: Detect configurable candlestick patterns from validated OHLC candles.
// ===============================================
const finite = (v) => Number.isFinite(Number(v));
function candleShape(c) {
  if (!c || !['open','high','low','close'].every(k => finite(c[k]))) throw new TypeError('A valid OHLC candle is required.');
  const open=Number(c.open), high=Number(c.high), low=Number(c.low), close=Number(c.close);
  if (high < Math.max(open,close) || low > Math.min(open,close) || high < low) throw new RangeError('Invalid OHLC relationship.');
  const range=high-low, body=Math.abs(close-open);
  return {open,high,low,close,range,body,upperWick:high-Math.max(open,close),lowerWick:Math.min(open,close)-low,direction:close>open?'BULLISH':close<open?'BEARISH':'NEUTRAL'};
}
export function detectCandlestickPatterns(candles, config={}) {
  if (!Array.isArray(candles) || !candles.length) throw new TypeError('candles must be a non-empty array.');
  const c=candleShape(candles.at(-1));
  const minRange=Number(config.minimumRange ?? 0);
  if (c.range <= minRange) return {status:'NO_PATTERN',patterns:[],candle:candles.at(-1)};
  const bodyRatio=c.body/c.range, upper=c.upperWick/c.range, lower=c.lowerWick/c.range;
  const patterns=[];
  if (config.dojiMaxBodyRatio !== undefined && bodyRatio <= Number(config.dojiMaxBodyRatio)) patterns.push({name:'DOJI',direction:'NEUTRAL',evidence:{bodyRatio}});
  if (config.hammerMaxBodyRatio !== undefined && bodyRatio <= Number(config.hammerMaxBodyRatio) && lower >= Number(config.hammerMinWickRatio) && upper <= Number(config.hammerMaxOppositeWickRatio)) patterns.push({name:'HAMMER',direction:'POTENTIAL_BULLISH',evidence:{bodyRatio,lowerWickRatio:lower,upperWickRatio:upper}});
  if (config.shootingStarMaxBodyRatio !== undefined && bodyRatio <= Number(config.shootingStarMaxBodyRatio) && upper >= Number(config.shootingStarMinWickRatio) && lower <= Number(config.shootingStarMaxOppositeWickRatio)) patterns.push({name:'SHOOTING_STAR',direction:'POTENTIAL_BEARISH',evidence:{bodyRatio,upperWickRatio:upper,lowerWickRatio:lower}});
  return {status:patterns.length?'PATTERN_FOUND':'NO_PATTERN',patterns,candle:candles.at(-1)};
}
export default detectCandlestickPatterns;

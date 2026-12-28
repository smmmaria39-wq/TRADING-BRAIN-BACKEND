// ===============================================
// File: src/analysis/market/market-condition.js
// Purpose: Classify supplied validated market features as trend, range or unclear.
// ===============================================
export function classifyMarketCondition({trendDirection,trendStrength,volatility,spread},config={}) {
 const required=['trendStrength','volatility','spread'];for(const k of required)if(!Number.isFinite(Number(arguments[0]?.[k])))throw new TypeError(`Valid ${k} is required.`);
 const minTrend=Number(config.minimumTrendStrength),maxVol=Number(config.maximumVolatility),maxSpread=Number(config.maximumSpread);if(![minTrend,maxVol,maxSpread].every(Number.isFinite))throw new Error('Market-condition thresholds must be explicitly configured.');
 if(Number(spread)>maxSpread||Number(volatility)>maxVol)return {condition:'UNCLEAR',reason:'SPREAD_OR_VOLATILITY_LIMIT'};if(Number(trendStrength)>=minTrend&&['UPTREND','DOWNTREND'].includes(trendDirection))return {condition:'TREND',direction:trendDirection,reason:'TREND_THRESHOLD_MET'};return {condition:'RANGE',direction:'NEUTRAL',reason:'TREND_THRESHOLD_NOT_MET'};
}
export default classifyMarketCondition;

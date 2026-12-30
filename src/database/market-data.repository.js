// Normalized candle persistence and chronological retrieval.
import {databaseService} from './database.service.js';
import {paths} from './database.schema.js';
const validCandle=c=>c&&typeof c==='object'&&Number.isFinite(Number(c.timestamp))&&Number.isFinite(Number(c.open))&&Number.isFinite(Number(c.high))&&Number.isFinite(Number(c.low))&&Number.isFinite(Number(c.close))&&Number(c.high)>=Number(c.low);
export const marketDataRepository=Object.freeze({
 async saveCandle(symbol,timeframe,candleId,candle){if(!validCandle(candle)||!candleId)throw new Error('Invalid market candle.');const path=paths.candles(symbol,timeframe,candleId);const existing=await databaseService.get(path);if(existing&&Number(existing.timestamp)===Number(candle.timestamp))return existing;return databaseService.set(path,{...candle,symbol,timeframe,candleId,storedAt:new Date().toISOString()});},
 async saveCandles(symbol,timeframe,candles){if(!Array.isArray(candles))throw new TypeError('Candles must be an array.');const updates={};for(const item of candles){if(!item?.candleId||!validCandle(item))throw new Error('Batch contains an invalid candle.');updates[item.candleId]={...item,symbol,timeframe,storedAt:new Date().toISOString()};}if(Object.keys(updates).length)await databaseService.update(paths.candleSeries(symbol,timeframe),updates);return Object.keys(updates).length;},
 getCandle(symbol,timeframe,candleId){return databaseService.get(paths.candles(symbol,timeframe,candleId));},
 async getCandles(symbol,timeframe,limit=500){if(!Number.isInteger(limit)||limit<1||limit>5000)throw new Error('Candle limit must be between 1 and 5000.');const value=await databaseService.get(paths.candleSeries(symbol,timeframe));const rows=Object.values(value||{}).filter(validCandle);rows.sort((a,b)=>Number(a.timestamp)-Number(b.timestamp)||String(a.candleId||'').localeCompare(String(b.candleId||'')));return rows.slice(-limit);},
 async getLatestCandle(symbol,timeframe){const rows=await this.getCandles(symbol,timeframe,1);return rows.at(-1)||null;}
});

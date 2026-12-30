// Validated, idempotent market-candle persistence and chronological replay retrieval.
import { databaseService } from './database.service.js';
import { paths } from './database.schema.js';

const validCandle = candle => Boolean(candle && typeof candle === 'object' &&
  Number.isFinite(Number(candle.timestamp)) && Number(candle.timestamp) > 0 &&
  ['open','high','low','close'].every(key => Number.isFinite(Number(candle[key])) && Number(candle[key]) > 0) &&
  Number(candle.high) >= Math.max(Number(candle.open), Number(candle.close), Number(candle.low)) &&
  Number(candle.low) <= Math.min(Number(candle.open), Number(candle.close), Number(candle.high)));
const normalize = (symbol,timeframe,candleId,candle) => ({...candle,symbol:String(symbol).toUpperCase(),timeframe:String(timeframe).toUpperCase(),candleId:String(candleId),timestamp:Number(candle.timestamp),open:Number(candle.open),high:Number(candle.high),low:Number(candle.low),close:Number(candle.close),...(candle.volume===undefined?{}:{volume:Number(candle.volume)})});
const sortChronologically = rows => rows.sort((a,b)=>Number(a.timestamp)-Number(b.timestamp)||String(a.candleId||'').localeCompare(String(b.candleId||'')));
export const marketDataRepository = Object.freeze({
 async saveCandle(symbol,timeframe,candleId,candle){
  if(!symbol||!timeframe||!candleId||!validCandle(candle)) throw new Error('Invalid market candle.');
  const path=paths.candles(symbol,timeframe,candleId), normalized=normalize(symbol,timeframe,candleId,candle);
  const existing=await databaseService.get(path);
  if(existing){ if(Number(existing.timestamp)!==normalized.timestamp) throw new Error('Candle ID already exists with a different timestamp.'); return existing; }
  return databaseService.set(path,{...normalized,storedAt:new Date().toISOString()});
 },
 async saveCandles(symbol,timeframe,candles){
  if(!symbol||!timeframe||!Array.isArray(candles)) throw new TypeError('Symbol, timeframe and candle array are required.');
  const updates={}, seenIds=new Set(), seenTimes=new Set();
  for(const item of candles){
   if(!item?.candleId||!validCandle(item)) throw new Error('Batch contains an invalid candle.');
   const id=String(item.candleId), stamp=String(Number(item.timestamp));
   if(seenIds.has(id)||seenTimes.has(stamp)) throw new Error('Batch contains duplicate candle IDs or timestamps.');
   seenIds.add(id);seenTimes.add(stamp);updates[id]={...normalize(symbol,timeframe,id,item),storedAt:new Date().toISOString()};
  }
  if(Object.keys(updates).length) await databaseService.update(paths.candleSeries(symbol,timeframe),updates);
  return Object.keys(updates).length;
 },
 getCandle(symbol,timeframe,candleId){return databaseService.get(paths.candles(symbol,timeframe,candleId));},
 async getCandles(symbol,timeframe,limit=500,range={}){
  if(!Number.isInteger(limit)||limit<1||limit>5000) throw new Error('Candle limit must be between 1 and 5000.');
  const {from,to}=range||{};
  if(from!==undefined&&(!Number.isFinite(Number(from)))) throw new Error('Invalid candle range start.');
  if(to!==undefined&&(!Number.isFinite(Number(to)))) throw new Error('Invalid candle range end.');
  if(from!==undefined&&to!==undefined&&Number(from)>Number(to)) throw new Error('Candle range start must not exceed end.');
  const value=await databaseService.get(paths.candleSeries(symbol,timeframe));
  const rows=sortChronologically(Object.values(value||{}).filter(validCandle).filter(c=>(from===undefined||Number(c.timestamp)>=Number(from))&&(to===undefined||Number(c.timestamp)<=Number(to))));
  // Keep the most recent requested rows while returning them oldest-to-newest for replay.
  return rows.slice(-limit);
 },
 async getCandlesBetween(symbol,timeframe,{from,to,limit=5000}={}){return this.getCandles(symbol,timeframe,limit,{from,to});},
 async getLatestCandle(symbol,timeframe){const rows=await this.getCandles(symbol,timeframe,1);return rows.at(-1)||null;}
});

// PAPER-only aggregates, backtest summaries and reproducible performance snapshots.
import { databaseService } from './database.service.js';
import { paths, DB_PATHS } from './database.schema.js';
const numericFields=['tradeCount','winCount','lossCount','netPnl','grossProfit','grossLoss','maxDrawdown','averagePnl'];
const validate=summary=>{if(!summary||typeof summary!=='object'||Array.isArray(summary))throw new TypeError('Analytics summary must be an object.');for(const key of numericFields)if(summary[key]!==undefined&&(!Number.isFinite(summary[key])||(summary[key]<0&&!['netPnl','averagePnl'].includes(key))))throw new Error(`Invalid analytics field: ${key}`);};
export const analyticsRepository=Object.freeze({
 async saveAggregate(period,key,aggregate){if(!period||!key)throw new Error('Analytics period and key are required.');validate(aggregate);return databaseService.set(paths.analytics(period,key),{...aggregate,period,key,mode:'PAPER',updatedAt:new Date().toISOString()});},
 getAggregate(period,key){return databaseService.get(paths.analytics(period,key));},
 getPerformanceSummary(){return databaseService.get(DB_PATHS.performanceSummary);},
 async savePerformanceSummary(summary){validate(summary);return databaseService.set(DB_PATHS.performanceSummary,{...summary,mode:'PAPER',updatedAt:new Date().toISOString()});},
 async saveBacktestResult(runId,result){if(!runId||!result||result.mode!=='PAPER')throw new Error('A run ID and PAPER backtest result are required.');validate(result);const record={...result,runId,period:'backtests',mode:'PAPER',savedAt:new Date().toISOString()};await databaseService.set(paths.analytics('backtests',runId),record);await databaseService.set(`analytics/backtests/index/${runId}`,record);return record;},
 getBacktestResult(runId){return databaseService.get(paths.analytics('backtests',runId));},
 async listBacktestResults(limit=100){if(!Number.isInteger(limit)||limit<1||limit>1000)throw new Error('Backtest result limit must be between 1 and 1000.');const rows=await databaseService.get(paths.analytics('backtests','index'));return Object.values(rows||{}).sort((a,b)=>String(b.savedAt||'').localeCompare(String(a.savedAt||''))).slice(0,limit);}
});

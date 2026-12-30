// PAPER simulation analytics aggregates and dashboard summary.
import {databaseService} from './database.service.js';
import {paths,DB_PATHS} from './database.schema.js';
const numericFields=['tradeCount','winCount','lossCount','netPnl','grossProfit','grossLoss'];
const validate=summary=>{if(!summary||typeof summary!=='object'||Array.isArray(summary))throw new TypeError('Analytics summary must be an object.');for(const key of numericFields)if(summary[key]!==undefined&&(!Number.isFinite(summary[key])||summary[key]<0&&key!=='netPnl'))throw new Error(`Invalid analytics field: ${key}`);};
export const analyticsRepository=Object.freeze({
 async saveAggregate(period,key,aggregate){validate(aggregate);return databaseService.set(paths.analytics(period,key),{...aggregate,period,key,mode:'PAPER',updatedAt:new Date().toISOString()});},
 getAggregate(period,key){return databaseService.get(paths.analytics(period,key));},
 getPerformanceSummary(){return databaseService.get(DB_PATHS.performanceSummary);},
 async savePerformanceSummary(summary){validate(summary);return databaseService.set(DB_PATHS.performanceSummary,{...summary,mode:'PAPER',updatedAt:new Date().toISOString()});}
});

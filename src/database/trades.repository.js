// Persistent PAPER-only virtual positions, account snapshot and closed trade history.
import {databaseService} from './database.service.js';
import {paths,DB_PATHS} from './database.schema.js';
const cleanLimit=limit=>{const n=Number(limit??200);if(!Number.isInteger(n)||n<1||n>5000)throw new Error('Position limit must be between 1 and 5000.');return n;};
export const tradesRepository=Object.freeze({
 async savePosition(positionId,position){if(!positionId||!position||position.mode!=='PAPER'||!['OPEN','CLOSED'].includes(position.status))throw new Error('Only valid PAPER positions can be persisted.');const record={...position,positionId,updatedAt:new Date().toISOString(),mode:'PAPER'};await databaseService.set(paths.virtualPosition(positionId),record);if(record.status==='CLOSED')await databaseService.set(`${paths.tradeHistory}/${positionId}`,record);return record;},
 getPosition(positionId){return databaseService.get(paths.virtualPosition(positionId));},
 async listPositions({status,limit=200,symbol}={}){if(status&&!['OPEN','CLOSED'].includes(status))throw new Error('Invalid position status.');const value=await databaseService.get(paths.virtualPositions);return Object.values(value||{}).filter(p=>p&&p.mode==='PAPER'&&(!status||p.status===status)&&(!symbol||String(p.symbol).toUpperCase()===String(symbol).toUpperCase())).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))).slice(0,cleanLimit(limit));},
 saveVirtualAccount(account){if(!account||account.mode!=='PAPER'||![account.balance,account.equity,account.realizedPnl,account.unrealizedPnl].every(Number.isFinite))throw new Error('Invalid PAPER virtual account snapshot.');return databaseService.set(DB_PATHS.virtualAccount,{...account,mode:'PAPER',updatedAt:new Date().toISOString()});},
 getVirtualAccount(){return databaseService.get(DB_PATHS.virtualAccount);},
 async listTradeHistory({limit=200,symbol}={}){const value=await databaseService.get(paths.tradeHistory);return Object.values(value||{}).filter(p=>p&&p.mode==='PAPER'&&(!symbol||String(p.symbol).toUpperCase()===String(symbol).toUpperCase())).sort((a,b)=>String(b.closedAt||'').localeCompare(String(a.closedAt||''))).slice(0,cleanLimit(limit));}
});

// PAPER-only virtual ledger, idempotent decision mapping and closed-trade history.
import { databaseService } from './database.service.js';
import { paths, DB_PATHS } from './database.schema.js';
const cleanLimit=limit=>{const n=Number(limit??200);if(!Number.isInteger(n)||n<1||n>5000)throw new Error('Record limit must be between 1 and 5000.');return n;};
const validPosition=p=>p&&p.mode==='PAPER'&&['OPEN','CLOSED'].includes(p.status)&&p.positionId;
export const tradesRepository=Object.freeze({
 async savePosition(positionId,position){
  if(!positionId||!validPosition(position)||String(position.positionId)!==String(positionId)) throw new Error('Only valid PAPER positions can be persisted.');
  const path=paths.virtualPosition(positionId),existing=await databaseService.get(path);
  if(existing?.status==='CLOSED'&&position.status==='OPEN') throw new Error('A closed virtual position cannot be reopened.');
  const record={...position,positionId:String(positionId),updatedAt:new Date().toISOString(),mode:'PAPER'};
  await databaseService.set(path,record);
  if(record.status==='CLOSED') await databaseService.set(`${paths.tradeHistory}/${positionId}`,record);
  return record;
 },
 getPosition(positionId){return databaseService.get(paths.virtualPosition(positionId));},
 async findPositionByDecisionId(decisionId){if(!decisionId)return null;const value=await databaseService.get(paths.virtualPositions);return Object.values(value||{}).find(p=>p&&p.mode==='PAPER'&&p.decisionId===decisionId)||null;},
 async listPositions({status,limit=200,symbol,from,to}={}){
  if(status&&!['OPEN','CLOSED'].includes(status))throw new Error('Invalid position status.');
  const value=await databaseService.get(paths.virtualPositions);
  return Object.values(value||{}).filter(p=>validPosition(p)&&(!status||p.status===status)&&(!symbol||String(p.symbol).toUpperCase()===String(symbol).toUpperCase())&&(from===undefined||Date.parse(p.openedAt||p.updatedAt)>=Number(from))&&(to===undefined||Date.parse(p.openedAt||p.updatedAt)<=Number(to))).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))).slice(0,cleanLimit(limit));
 },
 async saveVirtualAccount(account){if(!account||account.mode!=='PAPER'||![account.balance,account.equity,account.realizedPnl,account.unrealizedPnl].every(Number.isFinite))throw new Error('Invalid PAPER virtual account snapshot.');return databaseService.set(DB_PATHS.virtualAccount,{...account,mode:'PAPER',updatedAt:new Date().toISOString()});},
 getVirtualAccount(){return databaseService.get(DB_PATHS.virtualAccount);},
 async createVirtualAccount(account){const existing=await databaseService.get(DB_PATHS.virtualAccount);if(existing)return existing;return this.saveVirtualAccount(account);},
 async listTradeHistory({limit=200,symbol,from,to}={}){const value=await databaseService.get(paths.tradeHistory);return Object.values(value||{}).filter(p=>p&&p.mode==='PAPER'&&p.status==='CLOSED'&&(!symbol||String(p.symbol).toUpperCase()===String(symbol).toUpperCase())&&(from===undefined||Date.parse(p.closedAt)>=Number(from))&&(to===undefined||Date.parse(p.closedAt)<=Number(to))).sort((a,b)=>String(b.closedAt||'').localeCompare(String(a.closedAt||''))).slice(0,cleanLimit(limit));},
 async reconcileVirtualLedger(){
  const [account,positions,history]=await Promise.all([this.getVirtualAccount(),this.listPositions({limit:5000}),this.listTradeHistory({limit:5000})]);
  const errors=[];if(!account)errors.push('VIRTUAL_ACCOUNT_MISSING');
  for(const p of positions)if(!p.positionId||p.status!=='OPEN')errors.push(`INVALID_OPEN_POSITION:${p.positionId||'UNKNOWN'}`);
  for(const t of history)if(!t.positionId||t.status!=='CLOSED'||!Number.isFinite(t.realizedPnl))errors.push(`INVALID_CLOSED_TRADE:${t.positionId||'UNKNOWN'}`);
  const realized=history.reduce((sum,t)=>sum+Number(t.realizedPnl||0),0);
  return {mode:'PAPER',consistent:errors.length===0,errors,openPositionCount:positions.length,closedTradeCount:history.length,historyRealizedPnl:realized,accountRealizedPnl:account?.realizedPnl??null,checkedAt:new Date().toISOString()};
 }
});
